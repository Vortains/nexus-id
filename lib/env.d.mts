export const PROFILES: string[];
export const DEV_ONLY_VALUES: Record<string, string>;
export const CLIENT_SECRET_ENV: Record<string, string>;
export interface EnvValidation {
  profile: string;
  errors: string[];
  warnings: string[];
}
export const PROFILE_PIN_VAR: string;
export function deriveProfile(env: Record<string, string | undefined>): string | null;
export function resolveProfile(env: Record<string, string | undefined>): string | null;
export function pinProfile(env: Record<string, string | undefined>): { profile: string | null; errors: string[] };
export function isStrict(profile: string): boolean;
export function isDemoAllowed(env: Record<string, string | undefined>): boolean;
export function validateAppEnv(env: Record<string, string | undefined>): EnvValidation;
export function validateProviderEnv(env: Record<string, string | undefined>, opts?: { signingKeyExists?: boolean }): EnvValidation;
export function validateClientEnv(env: Record<string, string | undefined>, clientId: string): EnvValidation;
export function assertValid(result: EnvValidation, service: string): EnvValidation;
export function warningLines(result: EnvValidation, service: string): string[];
