import { Injectable, NotImplementedException } from '@nestjs/common';
import { OCRPlugin } from './interfaces';

/** NOT IMPLEMENTED: no OCR engine is bundled. The plugin exists so the contract is explicit. */
@Injectable()
export class UnavailableOcrPlugin implements OCRPlugin {
  readonly id = 'ocr-unavailable';

  async extractText(): Promise<string> {
    throw new NotImplementedException('OCR není implementováno (NOT IMPLEMENTED)');
  }
}
