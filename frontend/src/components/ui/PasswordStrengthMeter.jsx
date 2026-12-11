import { Check } from 'lucide-react';

const TRIVIAL_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password123',
  'qwerty',
  'qwerty123',
  'abcdef',
  'abc123',
]);

function evaluatePasswordQuality(password) {
  const value = typeof password === 'string' ? password : '';
  const hasMinLength = value.length >= 6;
  const hasGoodLength = value.length >= 8;
  const hasLower = /[a-z]/.test(value);
  const hasUpper = /[A-Z]/.test(value);
  const hasUpperAndLower = hasLower && hasUpper;
  const hasNumber = /\d/.test(value);
  const hasSymbol = /[^A-Za-z0-9]/.test(value);
  const isAllSameChar = value.length > 0 && /^(.)\1+$/.test(value);
  const isTrivial = TRIVIAL_PASSWORDS.has(value.toLowerCase()) || isAllSameChar;

  const rules = [
    { key: 'length', label: '8+ characters', met: hasGoodLength },
    { key: 'case', label: 'Upper & lowercase', met: hasUpperAndLower },
    { key: 'number', label: 'Number (0-9)', met: hasNumber },
    { key: 'symbol', label: 'Symbol (!@#)', met: hasSymbol },
  ];

  const metCount = rules.filter((r) => r.met).length;

  let level = 1;
  if (!hasMinLength || isTrivial || metCount <= 1) {
    level = 1;
  } else if (metCount === 2) {
    level = 2;
  } else if (metCount === 3) {
    level = 3;
  } else {
    level = 4;
  }

  const tiers = {
    1: {
      label: 'Weak',
      barColor: 'bg-[#e11d48]',
      textColor: 'text-[#b91c1c]',
      badgeBg: 'bg-[#fde8e8] border-[#f8c6c6]',
      hint: !hasMinLength
        ? 'Add at least 6 characters'
        : isTrivial
          ? 'Avoid easy sequences or repeated characters'
          : 'Add uppercase, numbers, or symbols',
    },
    2: {
      label: 'Fair',
      barColor: 'bg-amber-500',
      textColor: 'text-amber-800',
      badgeBg: 'bg-amber-50 border-amber-200',
      hint: 'Good start — mix in a symbol or extra length',
    },
    3: {
      label: 'Good',
      barColor: 'bg-teal-500',
      textColor: 'text-teal-800',
      badgeBg: 'bg-teal-50 border-teal-200',
      hint: 'Solid password — one more rule makes it Strong',
    },
    4: {
      label: 'Strong',
      barColor: 'bg-emerald-600',
      textColor: 'text-emerald-800',
      badgeBg: 'bg-emerald-50 border-emerald-200',
      hint: 'Great password quality',
    },
  };

  return {
    level,
    rules,
    ...tiers[level],
  };
}

export function PasswordStrengthMeter({ password }) {
  if (!password) {
    return (
      <p className="mt-1.5 text-[11px] text-slate-500">
        Minimum 6 characters. Mix uppercase, numbers, and symbols for a Strong password.
      </p>
    );
  }

  const quality = evaluatePasswordQuality(password);

  return (
    <div
      className="mt-2 rounded-2xl border border-emerald-950/10 bg-[#f6faf7] p-2.5"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-600">Password strength</span>
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${quality.badgeBg} ${quality.textColor}`}
        >
          {quality.label}
        </span>
      </div>

      {/* 4-segment quality bar */}
      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`h-1.5 rounded-full transition-colors ${
              segment <= quality.level ? quality.barColor : 'bg-slate-200'
            }`}
          />
        ))}
      </div>

      <p className={`mt-1.5 text-[11px] font-medium ${quality.textColor}`}>{quality.hint}</p>

      {/* Live rule checklist */}
      <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">
        {quality.rules.map((rule) => (
          <div
            key={rule.key}
            className={`flex items-center gap-1.5 text-[11px] ${
              rule.met ? 'font-semibold text-emerald-700' : 'text-slate-500'
            }`}
          >
            {rule.met ? (
              <Check className="h-3 w-3 shrink-0 text-emerald-600" />
            ) : (
              <span className="mx-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
            )}
            <span className="truncate">{rule.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
