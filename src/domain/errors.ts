/** RFC 9457-style problem payloads for API errors (contract-first API design). */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
}

export function problem(status: number, code: string, title: string, detail: string): Problem {
  return { type: `https://nexus-id.demo/problems/${code.toLowerCase().replace(/_/g, "-")}`, title, status, detail, code };
}

export class DomainError extends Error {
  constructor(public readonly prob: Problem) {
    super(prob.detail);
  }
}

export function badRequest(code: string, detail: string): DomainError {
  return new DomainError(problem(400, code, "Bad Request", detail));
}
export function unauthorized(code: string, detail: string): DomainError {
  return new DomainError(problem(401, code, "Unauthorized", detail));
}
export function forbidden(code: string, detail: string): DomainError {
  return new DomainError(problem(403, code, "Forbidden", detail));
}
export function notFound(code: string, detail: string): DomainError {
  return new DomainError(problem(404, code, "Not Found", detail));
}
export function tooManyRequests(code: string, detail: string): DomainError {
  return new DomainError(problem(429, code, "Too Many Requests", detail));
}
