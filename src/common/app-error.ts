import { BadRequestException, HttpStatus } from '@nestjs/common';
import { AppErrorCode } from './enums';

export class AppError extends BadRequestException {
  constructor(code: AppErrorCode, message: string, statusCode = HttpStatus.BAD_REQUEST) {
    super({ code, message, statusCode });
  }
}
