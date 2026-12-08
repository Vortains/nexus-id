const tones: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-800 border-emerald-200",
  red: "bg-red-50 text-red-800 border-red-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  blue: "bg-accent-50 text-accent-800 border-accent-200",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
  navy: "bg-navy-800 text-white border-navy-800",
};

export function toneForStatus(status: string): string {
  if (["GRANTED", "ACTIVE", "PROCESSED", "SUCCESS", "VERIFIED", "HEALTHY"].includes(status)) return "green";
  if (["REVOKED", "DEAD_LETTER", "FAILURE", "FAILED", "TERMINATED"].includes(status)) return "red";
  if (["PENDING", "NOT_SET", "SUSPENDED", "PROCESSING", "INFO", "PENDING_VERIFICATION"].includes(status)) return "amber";
  return "blue";
}

export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tones[tone] ?? tones.slate}`}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={toneForStatus(status)}>{status.replace(/_/g, " ")}</Badge>;
}
