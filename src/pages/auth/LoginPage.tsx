import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest } from '../../lib/api.ts';
import {
  Heart,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ArrowRight,
} from 'lucide-react';

interface LoginPageProps {
  onNavigate: (path: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onNavigate }) => {
  const { login, isLoading, error, clearError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [validationError, setValidationError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setValidationError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setValidationError('Silakan masukkan alamat email Anda.');
      return;
    }
    if (!password) {
      setValidationError('Silakan masukkan kata sandi.');
      return;
    }

    try {
      const user = await login(cleanEmail, password, rememberMe);

      // Sync guest checks in background without blocking navigation
      const pendingCheckStr = sessionStorage.getItem('pending_health_check');
      if (pendingCheckStr && user.role !== 'ADMIN') {
        try {
          const pendingData = JSON.parse(pendingCheckStr);
          sessionStorage.removeItem('pending_health_check');
          void apiRequest('/api/health', {
            method: 'POST',
            body: JSON.stringify({
              date: new Date().toISOString().split('T')[0],
              time: new Date().toTimeString().substring(0, 5),
              energy: pendingData.energy || 7,
              mood: pendingData.mood || 'Baik',
              bodyCondition: pendingData.bodyCondition || 'Segar',
              stomachCondition: pendingData.stomachCondition || 'Nyaman',
              stressLevel: pendingData.stressLevel || 3,
              notes: pendingData.symptoms ? `Pemeriksaan mandiri awal (Keluhan: ${pendingData.symptoms})` : 'Pemeriksaan mandiri awal',
            }),
          }).catch(() => {});
        } catch {}
      }

      const pendingMealStr = sessionStorage.getItem('pending_meal_check');
      if (pendingMealStr && user.role !== 'ADMIN') {
        try {
          const mealData = JSON.parse(pendingMealStr);
          sessionStorage.removeItem('pending_meal_check');
          void apiRequest('/api/meals', {
            method: 'POST',
            body: JSON.stringify({
              name: mealData.foodName,
              category: 'Makan Siang',
              portion: mealData.portion || '1 Porsi',
              date: new Date().toISOString().split('T')[0],
              time: new Date().toTimeString().substring(0, 5),
              notes: `Pemeriksaan efek makanan awal (Minuman: ${mealData.drinkNotes || 'Air Putih'})`,
              preMeal: {
                hungerLevel: 7,
                energy: 6,
                mood: 'Baik',
                stomachCondition: mealData.conditionBefore || 'Normal',
                bodyCondition: 'Normal',
                notes: 'Kondisi sebelum makan',
              },
              postMeal: {
                energy: 7,
                mood: 'Baik',
                fullnessLevel: 7,
                stomachCondition: 'Nyaman',
                notes: 'Menunggu follow-up respon lambung',
              },
            }),
          }).catch(() => {});
        } catch {}
      }

      if (user.role === 'ADMIN') {
        onNavigate('/admin/dashboard');
      } else {
        onNavigate('/app/dashboard');
      }
    } catch (err: any) {
      if (err?.message) {
        setValidationError(err.message);
      }
    }
  };


  return (
    <div className="min-h-screen bg-[#FFF5F3] flex items-center justify-center p-4 selection:bg-[#D9A6A0]/40 font-sans text-[#493B39]">
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-6">
          <div
            onClick={() => onNavigate('/')}
            className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#FFFCFA] border border-[#D9A6A0]/50 text-[#A87575] shadow-xs mb-3 cursor-pointer"
          >
            <Heart className="w-6 h-6 fill-[#D9A6A0] stroke-[#A87575]" />
          </div>
          <h1 className="font-serif text-2xl font-bold text-[#493B39] tracking-tight">
            Medika <span className="text-[#A87575] font-normal italic">Check</span>
          </h1>
          <p className="text-xs text-[#493B39]/70 mt-0.5 font-serif italic">
            Pendamping Kesehatan Mandiri & Ramah Keluarga
          </p>
        </div>

        {/* Card Form */}
        <div className="bg-[#FFFCFA] rounded-lg p-6 sm:p-8 border border-[#D9A6A0]/50 shadow-sm">
          
          {/* Guest Health Check CTA Banner */}
          <div className="mb-6 p-3.5 rounded-md bg-[#FAF0E8] border border-[#D9A6A0]/40 text-[#493B39] flex items-center justify-between">
            <div className="pr-2">
              <span className="text-[11px] font-bold text-[#8C5E58] uppercase tracking-wider block font-serif">
                Ingin Cek Tanpa Login?
              </span>
              <p className="text-[11px] text-[#493B39]/70 mt-0.5 leading-snug">
                Tersedia skrining kesehatan mental, respon makanan & fisik gratis.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3 py-1.5 rounded-md bg-[#A87575] hover:bg-[#8f5f5f] text-white font-medium text-xs shrink-0 transition-colors cursor-pointer"
            >
              Mulai Skrining →
            </button>
          </div>

          <div className="mb-5">
            <h2 className="font-serif text-xl font-bold text-[#493B39]">Masuk ke Portal Pasien</h2>
            <p className="text-xs text-[#493B39]/70 mt-1">
              Masukkan kredensial akun Anda untuk membuka rekam medis pribadi:
            </p>
          </div>

          {(error || validationError) && (
            <div className="mb-5 p-3 rounded-md bg-[#FAF0E8] border border-[#A87575]/50 text-[#8C5E58] text-xs font-medium flex items-start gap-2">
              <span className="font-bold shrink-0">Catatan:</span>
              <span>{validationError || error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email Field */}
            <div>
              <label className="block text-xs font-bold text-[#493B39] mb-1.5">
                Alamat Email <span className="text-[#A87575]">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#A87575]/60 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contoh: nama@email.com"
                  className="w-full pl-9 pr-3 py-2 rounded-md border border-[#D9A6A0]/50 text-xs sm:text-sm bg-white focus:outline-none focus:ring-1 focus:ring-[#A87575] focus:border-[#A87575] transition-colors"
                  required
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-bold text-[#493B39]">
                  Kata Sandi <span className="text-[#A87575]">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => onNavigate('/forgot-password')}
                  className="text-xs font-medium text-[#8C5E58] hover:underline cursor-pointer"
                >
                  Lupa kata sandi?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#A87575]/60 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-9 py-2 rounded-md border border-[#D9A6A0]/50 text-xs sm:text-sm bg-white focus:outline-none focus:ring-1 focus:ring-[#A87575] focus:border-[#A87575] transition-colors"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#493B39]/50 hover:text-[#493B39] cursor-pointer p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="remember"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 text-[#A87575] rounded border-[#D9A6A0] accent-[#A87575] cursor-pointer"
              />
              <label htmlFor="remember" className="text-xs text-[#493B39]/80 cursor-pointer select-none">
                Ingat saya di perangkat ini
              </label>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 px-4 rounded-md bg-[#A87575] hover:bg-[#8f5f5f] text-white font-medium text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Memeriksa data...</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Akun</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Register Link */}
          <div className="mt-5 text-center">
            <p className="text-xs text-[#493B39]/70">
              Belum memiliki akun?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="font-medium text-[#A87575] hover:underline cursor-pointer"
              >
                Daftar sekarang
              </button>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
