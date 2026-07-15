import { Injectable } from '@nestjs/common';

@Injectable()
export class MrWhiteService {
  normalizeGuess(value: string): string {
    return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
  }

  isCorrectGuess(guess: string, civilianWord: string): boolean {
    return this.normalizeGuess(guess) === this.normalizeGuess(civilianWord);
  }
}
