import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Mail, Phone, ShieldCheck, UserCheck } from 'lucide-react';
import { authApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Button, Modal } from '../../components/ui/Primitives';
import { PasswordStrengthMeter } from '../../components/ui/PasswordStrengthMeter';

const USER_TYPES = [
  { value: 'student', label: 'Student' },
  { value: 'employee', label: 'Employee' },
  { value: 'parent', label: 'Parent' },
  { value: 'visitor', label: 'Visitor' },
  { value: 'other', label: 'Other' },
];

const DEFAULT_PHONE_PREFIX = '+91';

function isAccountComplete(user) {
  return Boolean(
    user && user.emailVerified && user.phone && user.name && user.profileCompleted && user.hasPassword
  );
}

function PasswordPairFields({
  passwordLabel = 'Password',
  confirmLabel = 'Confirm password',
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  showPassword,
  onToggleShowPassword,
  showConfirmPassword,
  onToggleShowConfirmPassword,
}) {
  const hasConfirm = confirmPassword.length > 0;
  const passwordsMatch = hasConfirm && password === confirmPassword;

  return (
    <>
      <div>
        <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
          {passwordLabel} <span className="text-[#b91c1c]">*</span>
        </label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type={showPassword ? 'text' : 'password'}
            required
            minLength={6}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            placeholder="At least 6 characters"
            className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-10 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
          />
          <button
            type="button"
            onClick={onToggleShowPassword}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0b1f16]"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <PasswordStrengthMeter password={password} />
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
          {confirmLabel} <span className="text-[#b91c1c]">*</span>
        </label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type={showConfirmPassword ? 'text' : 'password'}
            required
            minLength={6}
            value={confirmPassword}
            onChange={(e) => onConfirmPasswordChange(e.target.value)}
            placeholder="Re-enter your password"
            className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-10 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
          />
          <button
            type="button"
            onClick={onToggleShowConfirmPassword}
            aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0b1f16]"
          >
            {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {hasConfirm && (
          <p
            className={`mt-1 text-[11px] font-semibold ${
              passwordsMatch ? 'text-emerald-700' : 'text-[#b91c1c]'
            }`}
          >
            {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
          </p>
        )}
      </div>
    </>
  );
}

export function AuthModal() {
  const { user, setUser, authModalState, closeAuthModal, completeVerification, finishAuthFlow, logout } =
    useAuth();
  const { showToast } = useToast();

  const userRef = useRef(user);
  userRef.current = user;

  // SIGNIN | SIGNUP_EMAIL | SIGNUP_OTP | SIGNUP_DETAILS | FORGOT_EMAIL | FORGOT_OTP | LINK_EMAIL | LINK_EMAIL_OTP
  const [step, setStep] = useState('SIGNIN');

  // Sign-In state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Sign-Up / Reset OTP state
  const [signupEmail, setSignupEmail] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [linkEmail, setLinkEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);

  // Sign-Up details state (also used to complete profile)
  const [name, setName] = useState('');
  const [profilePhone, setProfilePhone] = useState(DEFAULT_PHONE_PREFIX);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [userType, setUserType] = useState('other');
  const [affiliation, setAffiliation] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!authModalState.open) {
      setStep('SIGNIN');
      setLoginPassword('');
      setShowLoginPassword(false);
      setOtp('');
      setDevOtp('');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
      setErrorMsg('');
      setCooldown(0);
      return;
    }

    const currentUser = userRef.current;
    setErrorMsg('');
    setOtp('');
    setDevOtp('');
    setPassword('');
    setConfirmPassword('');

    if (currentUser && !currentUser.emailVerified) {
      setLinkEmail(currentUser.email || '');
      setStep('LINK_EMAIL');
    } else if (currentUser && !isAccountComplete(currentUser)) {
      setName(currentUser.name || '');
      setProfilePhone(currentUser.phone || DEFAULT_PHONE_PREFIX);
      setUserType(currentUser.userType || 'other');
      setAffiliation(currentUser.affiliation || '');
      setStep('SIGNUP_DETAILS');
    } else {
      setStep('SIGNIN');
    }
  }, [authModalState.open]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => setCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const populateSignupDetails = (nextUser) => {
    setName(nextUser?.name || '');
    setProfilePhone(nextUser?.phone || DEFAULT_PHONE_PREFIX);
    setPassword('');
    setConfirmPassword('');
    setUserType(nextUser?.userType || 'other');
    setAffiliation(nextUser?.affiliation || '');
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.login({
        identifier: identifier.trim(),
        password: loginPassword,
      });
      completeVerification(data);

      if (!data.user?.emailVerified) {
        setLinkEmail(data.user?.email || '');
        setOtp('');
        setDevOtp('');
        setCooldown(0);
        setStep('LINK_EMAIL');
      } else if (!isAccountComplete(data.user)) {
        populateSignupDetails(data.user);
        setStep('SIGNUP_DETAILS');
      } else {
        showToast({ type: 'success', title: 'Signed in', message: 'Welcome back!' });
        finishAuthFlow(data.user);
      }
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendSignupOtp = async (e) => {
    e?.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.sendOtp({
        channel: 'email',
        email: signupEmail,
        purpose: 'signup',
      });
      setSignupEmail(data.email || signupEmail);
      setOtp('');
      setDevOtp(data.devOtp || '');
      setCooldown(60);
      setStep('SIGNUP_OTP');
      showToast({
        type: 'info',
        title: 'OTP sent',
        message: data.devOtp
          ? `Dev mode OTP: ${data.devOtp}`
          : `Enter the 6-digit code sent to ${data.email || signupEmail}.`,
      });
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySignupOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.verifyOtp({
        channel: 'email',
        email: signupEmail,
        otp,
        purpose: 'signup',
      });
      completeVerification(data);

      if (!isAccountComplete(data.user)) {
        populateSignupDetails(data.user);
        setStep('SIGNUP_DETAILS');
      } else {
        showToast({ type: 'success', title: 'Signed in', message: 'Welcome back!' });
        finishAuthFlow(data.user);
      }
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteSignup = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const needsPassword = !user?.hasPassword || Boolean(password) || Boolean(confirmPassword);
    if (needsPassword) {
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Password and confirm password do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        phone: profilePhone.trim(),
        userType,
        affiliation: affiliation.trim() || null,
        ...(needsPassword ? { password, confirmPassword } : {}),
      };
      const data = await authApi.updateProfile(payload);
      showToast({
        type: 'success',
        title: 'Account created',
        message: 'You are all set to coordinate rides!',
      });
      finishAuthFlow(data.user);
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetOtp = async (e) => {
    e?.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.sendPasswordResetOtp(resetEmail);
      setResetEmail(data.email || resetEmail);
      setOtp('');
      setDevOtp(data.devOtp || '');
      setPassword('');
      setConfirmPassword('');
      setCooldown(60);
      setStep('FORGOT_OTP');
      showToast({
        type: 'info',
        title: 'Reset OTP sent',
        message: data.devOtp
          ? `Dev mode OTP: ${data.devOtp}`
          : `Enter the 6-digit code sent to ${data.email || resetEmail}.`,
      });
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and confirm password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await authApi.resetPassword({
        email: resetEmail,
        otp,
        password,
        confirmPassword,
      });
      completeVerification(data);

      if (!isAccountComplete(data.user)) {
        populateSignupDetails(data.user);
        setStep('SIGNUP_DETAILS');
      } else {
        showToast({
          type: 'success',
          title: 'Password updated',
          message: 'Signed in with your new password.',
        });
        finishAuthFlow(data.user);
      }
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendLinkEmailOtp = async (e) => {
    e?.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.sendLinkEmailOtp(linkEmail);
      setLinkEmail(data.email || linkEmail);
      setOtp('');
      setDevOtp(data.devOtp || '');
      setCooldown(60);
      setStep('LINK_EMAIL_OTP');
      showToast({
        type: 'info',
        title: 'Email OTP sent',
        message: data.devOtp
          ? `Dev mode OTP: ${data.devOtp}`
          : `Enter the 6-digit code sent to ${data.email || linkEmail}.`,
      });
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyLinkEmailOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const data = await authApi.verifyLinkEmailOtp(linkEmail, otp);
      setUser(data.user);

      if (!isAccountComplete(data.user)) {
        populateSignupDetails(data.user);
        setStep('SIGNUP_DETAILS');
      } else {
        showToast({ type: 'success', title: 'Email verified', message: 'You are ready to ride!' });
        finishAuthFlow(data.user);
      }
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setErrorMsg('');
    await logout();
    setOtp('');
    setDevOtp('');
    setCooldown(0);
    setStep('SIGNIN');
  };

  const showAuthTabs = step === 'SIGNIN' || step === 'SIGNUP_EMAIL';

  const titles = {
    SIGNIN: {
      title: 'Welcome back',
      subtitle:
        authModalState.reason || 'Sign in with your email or mobile number and password.',
    },
    SIGNUP_EMAIL: {
      title: 'Create your account',
      subtitle: 'Step 1 of 2: Verify your email address with a free 6-digit OTP.',
    },
    SIGNUP_OTP: {
      title: 'Verify email OTP',
      subtitle: `Enter the 6-digit code sent to ${signupEmail}.`,
    },
    SIGNUP_DETAILS: {
      title: 'Complete sign up',
      subtitle: 'Enter your name, mobile number (+91 default), and password.',
    },
    FORGOT_EMAIL: {
      title: 'Reset or set password',
      subtitle: 'Enter your registered email to receive a 6-digit verification code.',
    },
    FORGOT_OTP: {
      title: 'Set a new password',
      subtitle: `Enter the code sent to ${resetEmail} and choose your new password.`,
    },
    LINK_EMAIL: {
      title: 'Verify your email',
      subtitle: 'Email OTP verification is required to complete your account.',
    },
    LINK_EMAIL_OTP: {
      title: 'Enter email OTP code',
      subtitle: `We sent a 6-digit verification code to ${linkEmail}.`,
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

      {showAuthTabs && (
        <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#f2f7f4] p-1">
          <button
            type="button"
            onClick={() => {
              setStep('SIGNIN');
              setErrorMsg('');
            }}
            className={`cursor-pointer rounded-xl py-2 text-xs font-semibold transition-all ${
              step === 'SIGNIN'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-500 hover:text-[#0b1f16]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setStep('SIGNUP_EMAIL');
              setErrorMsg('');
            }}
            className={`cursor-pointer rounded-xl py-2 text-xs font-semibold transition-all ${
              step === 'SIGNUP_EMAIL'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-500 hover:text-[#0b1f16]'
            }`}
          >
            Sign Up
          </button>
        </div>
      )}

      {step === 'SIGNIN' && (
        <form onSubmit={handleSignIn} className="space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#0b1f16]">
              Email or mobile number <span className="text-[#b91c1c]">*</span>
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="you@gmail.com or 9876543210"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              10-digit mobile numbers automatically use India (+91).
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#0b1f16]">
                Password <span className="text-[#b91c1c]">*</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setResetEmail(identifier.includes('@') ? identifier.trim() : '');
                  setStep('FORGOT_EMAIL');
                }}
                className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Forgot / Set password?
              </button>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showLoginPassword ? 'text' : 'password'}
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-10 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword((prev) => !prev)}
                aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0b1f16]"
              >
                {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Sign In
          </Button>
        </form>
      )}

      {step === 'SIGNUP_EMAIL' && (
        <form onSubmit={handleSendSignupOtp} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#0b1f16]">
              Email address <span className="text-[#b91c1c]">*</span>
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={signupEmail}
                onChange={(e) => setSignupEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              We’ll send a 6-digit code to your Gmail/email. Next you’ll enter your mobile number
              (+91), name, and password.
            </p>
          </div>
          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Send Email OTP
          </Button>
        </form>
      )}

      {step === 'SIGNUP_OTP' && (
        <form onSubmit={handleVerifySignupOtp} className="space-y-4">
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
              Verification code <span className="text-[#b91c1c]">*</span>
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
            Verify Email OTP
          </Button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setStep('SIGNUP_EMAIL');
              }}
              className="font-medium text-slate-500 hover:text-[#0b1f16]"
            >
              Change email
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || submitting}
              onClick={handleSendSignupOtp}
              className="font-semibold text-emerald-700 hover:text-emerald-800 disabled:text-slate-400"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {step === 'SIGNUP_DETAILS' && (
        <form onSubmit={handleCompleteSignup} className="space-y-3">
          {user?.email && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
              <span className="flex min-w-0 items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="truncate font-semibold">{user.email}</span>
              </span>
              <span className="shrink-0 font-bold text-emerald-700">Verified</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
              Full name <span className="text-[#b91c1c]">*</span>
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mohan"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#0b1f16]">
                Mobile number <span className="text-[#b91c1c]">*</span>
              </label>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                India +91 default
              </span>
            </div>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="tel"
                required
                value={profilePhone}
                onChange={(e) => setProfilePhone(e.target.value)}
                placeholder="+919876543210"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Enter your 10-digit mobile number (default +91, or type another country code).
            </p>
          </div>

          {!user?.hasPassword && (
            <PasswordPairFields
              password={password}
              onPasswordChange={setPassword}
              confirmPassword={confirmPassword}
              onConfirmPasswordChange={setConfirmPassword}
              showPassword={showPassword}
              onToggleShowPassword={() => setShowPassword((prev) => !prev)}
              showConfirmPassword={showConfirmPassword}
              onToggleShowConfirmPassword={() => setShowConfirmPassword((prev) => !prev)}
            />
          )}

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
            Create Account & Continue
          </Button>

          <button
            type="button"
            onClick={handleSwitchAccount}
            className="w-full text-center text-xs font-medium text-slate-500 hover:text-[#0b1f16]"
          >
            Use a different account
          </button>
        </form>
      )}

      {step === 'FORGOT_EMAIL' && (
        <form onSubmit={handleSendResetOtp} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#0b1f16]">
              Registered email address <span className="text-[#b91c1c]">*</span>
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Send Password Reset OTP
          </Button>

          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setStep('SIGNIN');
            }}
            className="w-full text-center text-xs font-medium text-slate-500 hover:text-[#0b1f16]"
          >
            Back to Sign In
          </button>
        </form>
      )}

      {step === 'FORGOT_OTP' && (
        <form onSubmit={handleResetPassword} className="space-y-3.5">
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
            <label className="mb-1 block text-xs font-semibold text-[#0b1f16]">
              6-digit Email OTP <span className="text-[#b91c1c]">*</span>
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

          <PasswordPairFields
            passwordLabel="New password"
            confirmLabel="Confirm new password"
            password={password}
            onPasswordChange={setPassword}
            confirmPassword={confirmPassword}
            onConfirmPasswordChange={setConfirmPassword}
            showPassword={showPassword}
            onToggleShowPassword={() => setShowPassword((prev) => !prev)}
            showConfirmPassword={showConfirmPassword}
            onToggleShowConfirmPassword={() => setShowConfirmPassword((prev) => !prev)}
          />

          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Update Password & Sign In
          </Button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setStep('FORGOT_EMAIL');
              }}
              className="font-medium text-slate-500 hover:text-[#0b1f16]"
            >
              Change email
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || submitting}
              onClick={handleSendResetOtp}
              className="font-semibold text-emerald-700 hover:text-emerald-800 disabled:text-slate-400"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {step === 'LINK_EMAIL' && (
        <form onSubmit={handleSendLinkEmailOtp} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#0b1f16]">
              Email address <span className="text-[#b91c1c]">*</span>
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={linkEmail}
                onChange={(e) => setLinkEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="h-11 w-full rounded-2xl border border-emerald-950/10 bg-[#f2f7f4] pl-9 pr-3 text-sm text-[#0b1f16] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          <Button type="submit" loading={submitting} className="w-full" size="lg">
            Send Required Email OTP
          </Button>

          <button
            type="button"
            onClick={handleSwitchAccount}
            className="w-full text-center text-xs font-medium text-slate-500 hover:text-[#0b1f16]"
          >
            Use a different account
          </button>
        </form>
      )}

      {step === 'LINK_EMAIL_OTP' && (
        <form onSubmit={handleVerifyLinkEmailOtp} className="space-y-4">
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
              Email verification code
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
            Verify Email & Continue
          </Button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setStep('LINK_EMAIL');
              }}
              className="font-medium text-slate-500 hover:text-[#0b1f16]"
            >
              Change email
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || submitting}
              onClick={handleSendLinkEmailOtp}
              className="font-semibold text-emerald-700 hover:text-emerald-800 disabled:text-slate-400"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
