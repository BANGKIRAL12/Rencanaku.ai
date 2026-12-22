import type { ApiErrorCode } from "@/server/auth/http";

export class AttachmentProcessError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string, status: number) {
    super(message);
    this.name = "AttachmentProcessError";
    this.code = code;
    this.status = status;
  }
}
