interface VercelReq {
  method?: string;
}

interface VercelRes {
  status(code: number): VercelRes;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
}

export default function handler(_req: VercelReq, res: VercelRes): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ ok: true, runtime: 'vercel-serverless' });
}
