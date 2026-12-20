'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { authAPI } from '@/services/api';
import toast from 'react-hot-toast';
import { Cpu, IdCard, Mail, Lock, ArrowRight, ArrowLeft, Loader2, CheckCircle } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

const PASSWORD_COMPLEXITY_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*(),.?":{}|<>]).{8,}$/;

export default function ForgotPasswordPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push('/dashboard');
    }
  }, [isAuthenticated, isLoading, router]);

  const [step, setStep] = useState<'ic' | 'otp' | 'done'>('ic');
  const [icNumber, setIcNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanedIc = icNumber.trim().toUpperCase();
    if (!/^IC\d{7}$/.test(cleanedIc)) {
      toast.error('Invalid IC Number format (e.g. IC2024001)');
      return;
    }
    setIsSubmitting(true);
    try {
      await authAPI.forgotPassword({ ic_number: cleanedIc, method: 'email' });
      toast.success('If the account exists, a verification OTP has been sent to your registered email.');
      setIcNumber(cleanedIc);
      setStep('otp');
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to send reset OTP');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) {
      toast.error('Enter the 6-digit numeric OTP');
      return;
    }
    if (!PASSWORD_COMPLEXITY_RE.test(newPassword)) {
      toast.error('Password must be 8+ characters with uppercase, lowercase, number, and special character');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setIsSubmitting(true);
    try {
      await authAPI.verifyOtp({ ic_number: icNumber.trim().toUpperCase(), otp: otp.trim(), new_password: newPassword });
      toast.success('Password reset successfully!');
      setStep('done');
      setTimeout(() => { router.push('/login'); }, 2000);
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Invalid or expired OTP');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-gradient-to-br from-dark-50 to-primary-50 dark:from-dark-900 dark:to-dark-950">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center">
            <Cpu className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold text-dark-900 dark:text-white">Spark</span>
        </div>

        <div className="bg-white dark:bg-dark-800 rounded-2xl p-8 shadow-xl border border-dark-200 dark:border-dark-700">
          {step === 'ic' && (
            <form onSubmit={handleRequestOtp}>
              <h2 className="text-xl font-bold text-dark-900 dark:text-white mb-2">Forgot Password</h2>
              <p className="text-dark-500 dark:text-dark-400 mb-6 text-sm">
                Enter your IC Number to receive a verification OTP at your registered email address.
              </p>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">IC Number</label>
                  <div className="relative">
                    <IdCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                    <input
                      value={icNumber}
                      onChange={(e) => setIcNumber(e.target.value.toUpperCase())}
                      placeholder="IC2024001"
                      maxLength={9}
                      required
                      className="input-field pl-10"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2.5 p-3 rounded-xl border border-primary-500/30 bg-primary-50/70 dark:bg-primary-900/20 text-xs text-primary-700 dark:text-primary-300">
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>Verification OTP will be sent to your registered email address.</span>
                </div>

                <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-3 mt-2">
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : (
                    <span className="flex items-center justify-center gap-2">Send Email OTP <ArrowRight className="w-4 h-4" /></span>
                  )}
                </button>
              </div>
            </form>
          )}

          {step === 'otp' && (
            <form onSubmit={handleVerifyOtp}>
              <h2 className="text-xl font-bold text-dark-900 dark:text-white mb-2">Verify Email OTP</h2>
              <p className="text-dark-500 dark:text-dark-400 mb-6 text-sm">
                Enter the 6-digit OTP sent to your registered email address.
              </p>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">OTP Code</label>
                  <input
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    inputMode="numeric"
                    className="input-field text-center text-lg tracking-widest font-mono"
                    maxLength={6}
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">New Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower, number, special"
                      minLength={8}
                      maxLength={72}
                      required
                      className="input-field pl-10"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">Confirm Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm your new password"
                      minLength={8}
                      maxLength={72}
                      required
                      className="input-field pl-10"
                    />
                  </div>
                </div>

                <div className="flex gap-3">
                  <button type="button" onClick={() => setStep('ic')} className="btn-secondary flex-1 flex items-center justify-center gap-1">
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                  <button type="submit" disabled={isSubmitting} className="btn-primary flex-1">
                    {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : 'Reset Password'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {step === 'done' && (
            <div className="text-center py-8">
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200 }}>
                <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
              </motion.div>
              <h2 className="text-xl font-bold text-dark-900 dark:text-white mb-2">Password Reset!</h2>
              <p className="text-dark-500">Redirecting to login...</p>
            </div>
          )}
        </div>

        <p className="text-center text-sm text-dark-500 mt-6">
          <Link href="/login" className="text-primary-600 hover:text-primary-700 font-medium">Back to Login</Link>
        </p>
      </motion.div>
    </div>
  );
}
