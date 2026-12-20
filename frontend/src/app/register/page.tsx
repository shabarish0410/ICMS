'use client';

import PortalShell from '@/components/PortalShell';
import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { motion, AnimatePresence } from 'framer-motion';
import { Cpu, IdCard, Lock, Eye, EyeOff, ArrowRight, Loader2, User, Mail, Phone, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { authAPI, tokenStorage } from '@/services/api';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

interface RegisterForm {
  ic_number: string;
  full_name: string;
  email: string;
  mobile: string;
  password: string;
  otp: string;
}

export default function RegisterPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push('/dashboard');
    }
  }, [isAuthenticated, isLoading, router]);

  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const { register, handleSubmit, watch, trigger, formState: { errors } } = useForm<RegisterForm>({
    mode: 'onTouched'
  });

  const mobileNumber = watch('mobile');
  const formValues = watch();

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const handleSendOTP = async () => {
    // Validate first step fields
    const isValid = await trigger(['ic_number', 'full_name', 'email', 'mobile', 'password']);
    if (!isValid) return;

    setIsSubmitting(true);
    try {
      await authAPI.requestOtp(mobileNumber);
      toast.success('OTP sent to your mobile number!');
      setStep('otp');
      setResendCooldown(30);
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to send OTP');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (data: RegisterForm) => {
    setIsSubmitting(true);
    try {
      const res = await authAPI.register(data);
      toast.success('Registration successful!');

      // Save tokens and login the user
      tokenStorage.setTokens(res.data.access_token, res.data.refresh_token);

      // Redirect to profile setup/dashboard
      window.location.href = '/complete-profile';
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Registration failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PortalShell section="Student registration" photo="G2.jpg">
          <h2 className="text-2xl font-bold text-dark-900 dark:text-white mb-2">Create your account</h2>
          <p className="text-dark-500 dark:text-dark-400 mb-8">Use your student details to register for SPARK.</p>

          <form onSubmit={handleSubmit(handleRegister)} className="space-y-5">
            <AnimatePresence mode="wait">
              {step === 'details' ? (
                <motion.div
                  key="details"
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className="space-y-4"
                >
                  {/* Full Name */}
                  <div>
                    <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">Full Name</label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                      <input
                        {...register('full_name', {
                          required: 'Full name is required',
                          pattern: { value: /^[a-zA-Z\s\.]+$/, message: 'Name must contain only alphabets, spaces, and dots' }
                        })}
                        placeholder="Arjun Patel"
                        className="input-field pl-10"
                      />
                    </div>
                    {errors.full_name && <p className="text-xs text-red-500 mt-1">{errors.full_name.message}</p>}
                  </div>

                  {/* IC Number */}
                  <div>
                    <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">IC Number</label>
                    <div className="relative">
                      <IdCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                      <input
                        {...register('ic_number', {
                          required: 'IC Number is required',
                          pattern: { value: /^IC\d{7}$/, message: 'Format: IC followed by 7 digits (e.g., IC2024001)' }
                        })}
                        placeholder="IC2024001"
                        className="input-field pl-10"
                      />
                    </div>
                    {errors.ic_number && <p className="text-xs text-red-500 mt-1">{errors.ic_number.message}</p>}
                  </div>

                  {/* Email */}
                  <div>
                    <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">Email Address</label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                      <input
                        {...register('email', {
                          required: 'Email is required',
                          pattern: { value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i, message: 'Invalid email address' }
                        })}
                        type="email"
                        placeholder="arjun@example.com"
                        className="input-field pl-10"
                      />
                    </div>
                    {errors.email && <p className="text-xs text-red-500 mt-1">{errors.email.message}</p>}
                  </div>

                  {/* Mobile Number */}
                  <div>
                    <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">Mobile Number</label>
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                      <input
                        {...register('mobile', {
                          required: 'Mobile number is required',
                          pattern: { value: /^\d{10}$/, message: 'Must be exactly 10 digits' }
                        })}
                        placeholder="9876543210"
                        className="input-field pl-10"
                      />
                    </div>
                    {errors.mobile && <p className="text-xs text-red-500 mt-1">{errors.mobile.message}</p>}
                  </div>

                  {/* Password */}
                  <div>
                    <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">Password</label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-400" />
                      <input
                        {...register('password', {
                          required: 'Password is required',
                          minLength: { value: 8, message: 'Must be at least 8 characters' },
                          validate: {
                            upper: (v) => /[A-Z]/.test(v) || 'Must contain at least one uppercase letter',
                            lower: (v) => /[a-z]/.test(v) || 'Must contain at least one lowercase letter',
                            digit: (v) => /\d/.test(v) || 'Must contain at least one digit',
                            special: (v) => /[!@#$%^&*(),.?":{}|<>]/.test(v) || 'Must contain at least one special character'
                          }
                        })}
                        type={showPassword ? 'text' : 'password'}
                        placeholder="••••••••"
                        className="input-field pl-10 pr-10"
                      />
                      <button type="button" onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-dark-400 hover:text-dark-600">
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {errors.password && <p className="text-xs text-red-500 mt-1">{errors.password.message}</p>}
                  </div>

                  <button
                    type="button"
                    onClick={handleSendOTP}
                    disabled={isSubmitting}
                    className="btn-primary w-full py-3 mt-2"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                    ) : (
                      <span className="flex items-center justify-center gap-2">Verify Mobile via OTP <ArrowRight className="w-4 h-4" /></span>
                    )}
                  </button>
                </motion.div>
              ) : (
                <motion.div
                  key="otp"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-4"
                >
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-dark-800/50 border border-slate-100 dark:border-dark-800 text-center">
                    <ShieldCheck className="w-12 h-12 text-primary-500 mx-auto mb-2" />
                    <p className="text-sm font-medium text-dark-800 dark:text-white">Verify SMS OTP</p>
                    <p className="text-xs text-dark-500 dark:text-dark-400 mt-1">
                      We have sent a 6-digit OTP code to <strong className="text-primary-600 dark:text-primary-400">{mobileNumber}</strong>.
                    </p>
                  </div>

                  {/* OTP Input */}
                  <div>
                    <label className="block text-sm font-medium text-dark-700 dark:text-dark-300 mb-1.5">6-Digit Verification Code</label>
                    <input
                      {...register('otp', {
                        required: 'Verification code is required',
                        pattern: { value: /^\d{6}$/, message: 'Must be exactly 6 digits' }
                      })}
                      placeholder="123456"
                      className="input-field text-center text-xl font-bold tracking-widest"
                      maxLength={6}
                    />
                    {errors.otp && <p className="text-xs text-red-500 mt-1 text-center">{errors.otp.message}</p>}
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-primary w-full py-3"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                    ) : (
                      <span>Complete Registration</span>
                    )}
                  </button>

                  <div className="flex justify-between items-center text-sm mt-4">
                    <button
                      type="button"
                      onClick={() => setStep('details')}
                      className="text-dark-500 dark:text-dark-400 hover:text-dark-700 dark:hover:text-white transition-colors"
                    >
                      ← Back to details
                    </button>
                    {resendCooldown > 0 ? (
                      <span className="text-dark-400">Resend OTP in {resendCooldown}s</span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendOTP}
                        className="text-primary-600 hover:text-primary-700 font-semibold transition-colors"
                      >
                        Resend Code
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </form>

          <p className="mt-8 text-center text-sm text-dark-500 dark:text-dark-400">
            Already have an account?{' '}
            <Link href="/login" className="text-primary-600 hover:text-primary-700 font-medium transition-colors">
              Sign in
            </Link>
          </p>
    </PortalShell>
  );
}
