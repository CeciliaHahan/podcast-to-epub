import { randomBytes } from "node:crypto";

function createId(prefix) {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

export class ApiError extends Error {
  constructor(status, code, message, requestId = createId("req")) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export function toErrorResponse(error) {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          request_id: error.requestId,
        },
      },
    };
  }
  const requestId = createId("req");
  return {
    status: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
        request_id: requestId,
      },
    },
  };
}
