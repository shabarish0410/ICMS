'use client';

import PortalShell from '@/components/PortalShell';
import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { IdCard, Lock, Eye, EyeOff, ArrowRight, Loader2 } from 'lucide-react';
import Link from 'next/link';

interface LoginForm {
  ic_number: string;
  password: string;
}

export default function LoginPage() {
  const { login, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<LoginForm>();
  
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push('/dashboard');
    }
  }, [isAuthenticated, isLoading, router]);

  const onSubmit = async (data: LoginForm) => {
    setIsSubmitting(true);
    try {
      const result = await login(data.ic_number, data.password);

      toast.success('Welcome back!');

      if (result.must_change_password) {
        router.push('/complete-profile?step=password');
      } else if (!result.is_profile_completed) {
        router.push('/complete-profile');
      } else {
        router.push('/dashboard');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Login failed. Please check your credentials.');
      setIsSubmitting(false);
    }
  };

  return (
    <PortalShell section="Student and admin portal" photo="G5.jpg">
          <h2 className="text-2xl font-bold tracking-tight mb-2">Welcome back</h2>
              <p className="text-dark-600 dark:text-dark-300 text-sm">Sign in to your account to continue</p>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 mt-7">
              {/* IC Number */}
              <div>
                <label className="block text-sm font-medium text-dark-600 dark:text-dark-300 mb-1.5" htmlFor="login-ic">
                  IC Number
                </label>
                <div className="relative">
                  <IdCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-dark-600 dark:text-dark-300 pointer-events-none" />
                  <input
                    {...register('ic_number', {
                      required: 'IC Number is required',
                      pattern: { value: /^IC\d{7}$/, message: 'Format: IC followed by 7 digits' }
                    })}
                    placeholder="e.g. IC2024004"
                    className="w-full pl-11 pr-4 py-3 bg-white dark:bg-dark-900 border border-slate-300 dark:border-dark-600 text-dark-900 dark:text-white rounded-xl focus:outline-none focus:border-[#064b91] focus:ring-1 focus:ring-[#064b91] transition-all duration-200"
                    id="login-ic"
                    autoComplete="username"
                  />
                </div>
                {errors.ic_number && <p className="text-xs text-red-400 mt-1.5">{errors.ic_number.message}</p>}
              </div>

              {/* Password */}
              <div>
                <label className="block text-sm font-medium text-dark-600 dark:text-dark-300 mb-1.5" htmlFor="login-password">
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-dark-600 dark:text-dark-300 pointer-events-none" />
                  <input
                    {...register('password', { required: 'Password is required' })}
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    className="w-full pl-11 pr-11 py-3 bg-white dark:bg-dark-900 border border-slate-300 dark:border-dark-600 text-dark-900 dark:text-white rounded-xl focus:outline-none focus:border-[#064b91] focus:ring-1 focus:ring-[#064b91] transition-all duration-200"
                    id="login-password"
                    autoComplete="current-password"
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-dark-600 dark:text-dark-300 hover:text-white transition-colors duration-200">
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {errors.password && <p className="text-xs text-red-400 mt-1.5">{errors.password.message}</p>}
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-1 pb-1">
                <label className="flex items-center gap-2.5 text-sm text-dark-600 dark:text-dark-300 cursor-pointer transition-colors duration-200 group">
                  <div className="relative flex items-center justify-center">
                    <input type="checkbox" className="peer sr-only" />
                    <div className="w-4 h-4 border-2 border-[#94A3B8] rounded bg-transparent group-hover:border-[#064b91] peer-checked:bg-[#064b91] peer-checked:border-[#064b91] transition-all duration-200" />
                    <svg className="absolute w-2.5 h-2.5 text-white opacity-0 peer-checked:opacity-100 pointer-events-none transition-opacity duration-200" viewBox="0 0 14 14" fill="none">
                      <path d="M3 8L6 11L11 3.5" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
                    </svg>
                  </div>
                  Remember me
                </label>
                <Link href="/forgot-password" className="text-sm text-primary-700 dark:text-blue-200 hover:underline font-medium transition-colors duration-200">
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-12 bg-[#064b91] hover:bg-[#053e7c] text-white rounded-xl font-semibold text-sm transition-colors duration-200 flex items-center justify-center disabled:opacity-70 disabled:pointer-events-none"
                id="login-submit"
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <span className="flex items-center gap-2">Sign In <ArrowRight className="w-4 h-4" /></span>
                )}
              </button>
            </form>

          <p className="mt-6 text-center text-sm text-dark-600 dark:text-dark-300">
            Don&apos;t have an account?{' '}
            <Link href="/register" className="text-primary-700 dark:text-blue-200 hover:underline font-medium transition-colors duration-200">
              Register here
            </Link>
          </p>
          <p className="mt-3 text-center text-sm">
            <Link href="/#about" className="text-primary-600 dark:text-primary-300">About SPARK</Link>
          </p>
    </PortalShell>
  );
}
