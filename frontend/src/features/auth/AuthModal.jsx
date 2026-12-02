import { useEffect, useState } from 'react';
import { Phone, ShieldCheck, UserCheck } from 'lucide-react';
import { authApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Button, Modal } from '../../components/ui/Primitives';

const USER_TYPES = [
  { value: 'student', label: 'Student' },
  { value: 'employee', label: 'Employee' },
  { value: 'parent', label: 'Parent' },
  { value: 'visitor', label: 'Visitor' },
  { value: 'other', label: 'Other' },
];

export function AuthModal() {
  const { authModalState, closeAuthModal, completeVerification, finishAuthFlow } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState('PHONE'); // PHONE | OTP | PROFILE
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [name, setName] = useState('');
  const [userType, setUserType] = useState('other');
  const [affiliation, setAffiliation] = useState('');

  useEffect(() => {
    if (!authModalState.open) {
      setStep('PHONE');
      setOtp('');
      setDevOtp('');
      setErrorMsg('');
      setCooldown(0);
    }
  }, [authModalState.open]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => setCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSendOtp = async (e) => {
    e?.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.sendOtp(phone);
      setPhone(data.phone);
      setDevOtp(data.devOtp || '');
      setCooldown(60);
      setStep('OTP');
      showToast({
        type: 'info',
        title: 'OTP sent',
        message: data.devOtp
          ? `Dev mode OTP: ${data.devOtp}`
          : `Enter the 6-digit code sent to ${data.phone}.`,
      });
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.verifyOtp(phone, otp);
      completeVerification(data);

      if (data.user?.profileCompleted) {
        showToast({ type: 'success', title: 'Phone verified', message: 'Welcome back!' });
        finishAuthFlow(data.user);
      } else {
        setName(data.user?.name || '');
        setUserType(data.user?.userType || 'other');
        setAffiliation(data.user?.affiliation || '');
        setStep('PROFILE');
      }
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.updateProfile({
        name: name.trim(),
        userType,
        affiliation: affiliation.trim() || null,
      });
      showToast({ type: 'success', title: 'Profile ready', message: 'You can now join and coordinate rides.' });
      finishAuthFlow(data.user);
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const titles = {
    PHONE: {
      title: 'Verify your phone',
      subtitle: authModalState.reason || 'Phone OTP verification unlocks requests, groups, and chat.',
    },
    OTP: {
      title: 'Enter 6-digit code',
      subtitle: `We sent a verification code to ${phone}.`,
    },
    PROFILE: {
      title: 'Quick profile setup',
      subtitle: 'Let fellow passengers know who is coordinating.',
    },
  };

  return (
    <Modal
      open={authModalState.open}
      onClose={closeAuthModal}
      title={titles[step].title}
      subtitle={titles[step].subtitle}
    >
      {errorMsg && (
        <div className="mb-3 rounded-xl border border-[#f8c6c6] bg-[#fde8e8] px-3 py-2 text-xs font-medium text-[#b91c1c]">
          {errorMsg}
        </div>
      )}

      {step === 'PHONE' && (
        <form onSubmit={handleSendOtp} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#0b1f16]">
              Mobile number
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Include country code (e.g. +91). OTP confirms phone control, not identity.
            </p>
          </div>
          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Send OTP
          </Button>
        </form>
      )}

      {step === 'OTP' && (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          {devOtp && (
            <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
              <span>
                Dev OTP: <strong className="font-bold tracking-wider">{devOtp}</strong>
              </span>
              <button
                type="button"
                onClick={() => setOtp(devOtp)}
                className="font-semibold text-emerald-700 underline"
              >
                Auto-fill
              </button>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#0b1f16]">
              Verification code
            </label>
            <div className="relative">
              <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-base font-semibold tracking-[0.25em] text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Verify & Continue
          </Button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setStep('PHONE')}
              className="font-medium text-slate-500 hover:text-[#0b1f16]"
            >
              Change number
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || submitting}
              onClick={handleSendOtp}
              className="font-semibold text-emerald-700 hover:text-emerald-800 disabled:text-slate-400"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {step === 'PROFILE' && (
        <form onSubmit={handleSaveProfile} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
              Your name
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Giri"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
              I am travelling as
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {USER_TYPES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setUserType(opt.value)}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    userType === opt.value
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-[#f6faf7]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
              Affiliation <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              type="text"
              value={affiliation}
              onChange={(e) => setAffiliation(e.target.value)}
              placeholder="College, company, or neighbourhood"
              className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] px-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
            />
          </div>

          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Finish Setup
          </Button>
        </form>
      )}
    </Modal>
  );
}
