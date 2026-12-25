/**
 * MedX decision-support engine. The deterministic report is NOT generative AI.
 * It intentionally avoids treatment, dosage, and diagnosis recommendations.
 * Generative explanations require an explicitly configured provider and consent.
 */
const clean = value => String(value ?? '').trim();
export const canonicalDrug = value => clean(value).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

export function clinicalSafetyReport({patient = {}, prescriptions = [], tests = []} = {}) {
  const warnings = [];
  const sensitivities = [];
  const allergyList = clean(patient.allergies).split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
  for (const test of tests) {
    if (test.status !== 'completed') continue;
    for (const ab of (test.antibiotics || [])) {
      sensitivities.push({drug: clean(ab.drug), status: ab.level, mic: ab.mic ?? null,
        organism: clean(test.organism) || 'Ko‘rsatilmagan', sample: clean(test.sample_type) || 'Ko‘rsatilmagan',
        date: clean(test.collected_at).slice(0, 10)});
    }
  }
  for (const rx of prescriptions) {
    if (rx.status !== 'active') continue;
    const drug = canonicalDrug(rx.drug);
    for (const allergy of allergyList) {
      const a = canonicalDrug(allergy);
      if (a && (drug === a || (a.length >= 5 && drug.includes(a)))) {
        warnings.push({severity: 'high', source: 'allergy', prescription_code: rx.code,
          message: `${rx.drug} preparati bemorning yozib qo‘yilgan allergiyasi (${allergy}) bilan nomi bo‘yicha mos kelishi mumkin. Shifokor/farmatsevt tekshirishi kerak.`});
      }
    }
    const matches = sensitivities.filter(s => canonicalDrug(s.drug) === drug).sort((a,b)=>b.date.localeCompare(a.date));
    if (matches.some(s => s.status === 'R')) warnings.push({severity: 'high', source: 'resistance', prescription_code: rx.code,
      message: `${rx.drug} bo‘yicha laboratoriyada R (rezistent) holati qayd etilgan. Organizm, namuna va sanani mutaxassis qayta ko‘rsin.`});
    else if (matches.some(s => s.status === 'I')) warnings.push({severity: 'review', source: 'intermediate', prescription_code: rx.code,
      message: `${rx.drug} bo‘yicha I qayd etilgan; talqini amaldagi CLSI/EUCAST standartiga va klinik vaziyatga bog‘liq.`});
    if (matches.length === 0) warnings.push({severity: 'info', source: 'no_test', prescription_code: rx.code,
      message: `${rx.drug} uchun ushbu bemor kartasida mos antibiotik sezuvchanligi natijasi topilmadi.`});
  }
  const counts = {tests: tests.length, completed_tests: tests.filter(t=>t.status === 'completed').length,
    prescriptions: prescriptions.length, active_prescriptions: prescriptions.filter(r=>r.status === 'active').length,
    resistance_flags: warnings.filter(w=>w.source === 'resistance').length,
    potential_name_allergies: warnings.filter(w=>w.source === 'allergy').length};
  return {counts, warnings, sensitivities: sensitivities.slice(0, 35),
    disclaimer: 'Avtomatik tekshiruv tashxis yoki davolash tavsiyasi emas. R/S/I va MIC yakka holda terapiyani belgilamaydi. Natijalarni tegishli mutaxassis tasdiqlashi shart.'};
}

export const aiConfigured = () => Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
const systemPrompt = `Siz MedX shifokorlar va laboratoriyalar uchun o‘zbekcha klinik hujjatlarni tushuntirish yordamchisisiz.
Faqat berilgan SHAXSSIZLANTIRILGAN ma'lumotga tayaning. Taxmin bilan fakt yaratmang.
Hech qachon antibiotik, doza yoki davolash kursini buyurmang, tashxis qo‘ymang, klinik qarorni avtomatlashtirmang.
Antibiotik sezuvchanligi S/I/R va MIC klinik kontekst hamda EUCAST/CLSI breakpoints bilan baholanishini eslating.
Shoshilinch xavf yoki allergiya bo‘lsa, shifokor/farmatsevt ko‘rigini tavsiya eting.
Savol tibbiyotdan tashqari bo‘lsa, MedX doirasidagi texnik vazifalarni qisqa tushuntiring.
Javob qisqa, aniq, tekshiriladigan va foydalanuvchi tilida bo‘lsin. Natija oxirida: 'Klinik qaror mutaxassis zimmasida.'`; 

export async function generateAiSummary({question, mode, report}) {
  const prompt = `Vazifa: ${mode === 'laboratory' ? 'laboratoriya tahlil natijalarini oddiy tilda sharhlash' : mode === 'safety' ? 'tekshirilishi kerak bo‘lgan qarama-qarshiliklarni qisqa sharhlash' : 'klinik ma’lumotlar xulosasini tayyorlash'}.\nSavol: ${clean(question).slice(0, 800)}\n` +
    `Faqat anonim ma’lumotlar: ${JSON.stringify(report).slice(0, 9000)}`;
  const controller = new AbortController();
  const kill = setTimeout(() => controller.abort(), 25000);
  try {
    if (process.env.GEMINI_API_KEY) {
      const configured = clean(process.env.GEMINI_MODEL);
      const candidates = [...new Set([
        configured,
        'gemini-2.5-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-3.8-flash',
      ].filter(Boolean))];
      let lastError = null;
      for (const model of candidates) {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method:'POST', signal: controller.signal, headers:{'content-type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
          body:JSON.stringify({systemInstruction:{parts:[{text:systemPrompt}]},contents:[{role:'user',parts:[{text:prompt}]}],
            generationConfig:{temperature:0.15,maxOutputTokens:1200}})});
        if (!response.ok) {
          lastError = new Error(response.status === 503 || response.status === 429
            ? `AI xizmati vaqtincha band (${response.status}). Bir ozdan so‘ng qayta urinib ko‘ring.`
            : `Gemini API xatosi (${response.status}). Model va API kalitni tekshiring.`);
          if ([404, 429, 500, 502, 503, 504].includes(response.status)) continue;
          throw lastError;
        }
        const data = await response.json();
        const answer = data.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('\n').trim();
        if (!answer) {
          lastError = new Error('AI javob qaytarmadi. Savolni qisqaroq yoki aniqroq yozib qayta urinib ko‘ring.');
          continue;
        }
        return {answer, provider:'Gemini', model};
      }
      throw lastError || new Error('AI xizmati vaqtincha mavjud emas.');
    }
    if (process.env.OPENAI_API_KEY) {
      const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
      const base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
      const response = await fetch(`${base.replace(/\/$/,'')}/chat/completions`,{method:'POST',signal:controller.signal,
        headers:{'content-type':'application/json',Authorization:`Bearer ${process.env.OPENAI_API_KEY}`},
        body:JSON.stringify({model,temperature:0.15,max_tokens:1100,messages:[{role:'system',content:systemPrompt},{role:'user',content:prompt}]})});
      if (!response.ok) throw new Error(`AI xizmati xatosi (${response.status}).`);
      const data=await response.json(),answer=clean(data.choices?.[0]?.message?.content);
      if (!answer) throw new Error('AI javob qaytarmadi.');
      return {answer, provider:'OpenAI-compatible', model};
    }
    throw new Error('AI model sozlanmagan. Serverda GEMINI_API_KEY yoki OPENAI_API_KEY kiriting.');
  } finally { clearTimeout(kill); }
}