import type { ScanToolId } from '../../shared/types.ts';

async function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  const { GoogleGenAI } = await import('@google/genai');
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export async function analyzeScanWithGemini(params: {
  tool: ScanToolId;
  target: string;
  normalized: unknown;
  summary: string;
}): Promise<string> {
  const [{ ThinkingLevel }, ai] = await Promise.all([
    import('@google/genai'),
    getGeminiClient(),
  ]);

  const prompt = [
    `Analyze the following real MeshPilot diagnostic scan result:`,
    `Tool: ${params.tool}`,
    `Target: ${params.target}`,
    `Summary: ${params.summary}`,
    `Structured Telemetry:`,
    JSON.stringify(params.normalized, null, 2).slice(0, 12000),
    ``,
    `Provide:`,
    `1. Security & reliability posture assessment based strictly on the observed telemetry above (do not invent unseen findings).`,
    `2. Specific risks or anomalies detected (if none, confirm clean baseline).`,
    `3. Concrete, prioritized remediation or verification steps for an infrastructure/security engineer.`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      systemInstruction:
        'You are a senior network and application security analyst inside MeshPilot. Ground every observation strictly in the provided scan JSON. Be concise, technical, and actionable without hallucinating metrics.',
    },
  });

  return (response.text ?? '').trim() || 'No analysis generated.';
}

export async function quickTriageWithGemini(params: {
  tool: ScanToolId;
  target: string;
  summary: string;
  findingsCount: number;
}): Promise<string> {
  const ai = await getGeminiClient();

  const prompt = `In one concise sentence (max 28 words), summarize the operational priority for this ${params.tool} scan on "${params.target}": ${params.summary} (findingsCount=${params.findingsCount}).`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents: prompt,
  });

  return (response.text ?? '').trim() || params.summary;
}
