import { BadGatewayException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FaceAction } from './dto';

export interface VisionResult {
  passed: boolean;
  isReal: boolean;
  realScore: number;
  quality: number;
  embedding: number[];
  reason?: string;
}

@Injectable()
export class VisionService {
  constructor(private readonly config: ConfigService) {}

  async analyze(action: FaceAction, frames: string[]): Promise<VisionResult> {
    try {
      const response = await fetch(`${this.config.get('VISION_URL') ?? 'http://localhost:8000'}/analyze-step`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, frames }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) throw new Error(`vision status ${response.status}`);
      const result = await response.json() as VisionResult;
      if (!Array.isArray(result.embedding) || result.embedding.length < 128) throw new Error('invalid embedding');
      return result;
    } catch (error) {
      throw new BadGatewayException(`Vision engine unavailable: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }
}
