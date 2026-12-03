import BrandLogo from '../../../shared/components/BrandLogo.jsx';
import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { authApi } from '../../../lib/api';

const AuthPage = () => {
  const navigate = useNavigate();
  const [isLogin, setIsLogin] = useState(true);

  const [loginPhone, setLoginPhone] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [apiError, setApiError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastRequestedPhone, setLastRequestedPhone] = useState('');

  const isLoginValid = loginPhone.length === 10 && /^\d+$/.test(loginPhone);
  const isSignupValid = signupPhone.length === 10 && /^\d+$/.test(signupPhone);

  const handleRequestOtp = async (phone, type, extraData = {}) => {
    if (loading || lastRequestedPhone === phone) return;
    setLoading(true);
    setApiError('');
    try {
      const response = await authApi.requestOtp(phone, 'WhatsApp', type, extraData);
      
      // Always set lastRequestedPhone to prevent infinite loops on error
      setLastRequestedPhone(phone);

      if (response.message === 'OTP sent successfully') {
        navigate('/user/otp', { state: { phone, channel: 'WhatsApp' } });
      } else {
        const errorMsg = response.message || 'Something went wrong';
        setApiError(errorMsg);
        if (errorMsg === 'Your number is not registered') {
            toast.error('This number is not registered yet.', {
                icon: '🚫',
                style: { borderRadius: '20px', background: '#333', color: '#fff', fontSize: '12px', fontWeight: 'bold' }
            });
        }
      }
    } catch (error) {
      setApiError('Server error. Please try again later.');
      setLastRequestedPhone(phone); // Also set here to stop the loop
    } finally {
      setLoading(false);
    }
  };

  // Auto-trigger for Login
  React.useEffect(() => {
    if (isLogin && isLoginValid && !loading && lastRequestedPhone !== loginPhone) {
      handleRequestOtp(loginPhone, 'login');
    }
  }, [loginPhone, isLogin, isLoginValid, loading, lastRequestedPhone]);

  // Auto-trigger for Signup
  React.useEffect(() => {
    if (!isLogin && isSignupValid && !loading && lastRequestedPhone !== signupPhone) {
      handleRequestOtp(signupPhone, 'signup', { 
        customerType: 'individual' 
      });
    }
  }, [signupPhone, isLogin, isSignupValid, loading, lastRequestedPhone]);

  const containerVariants = useMemo(() => ({
    hidden: { opacity: 0, y: 20 },
    visible: { 
      opacity: 1, 
      y: 0,
      transition: { 
        duration: 0.5,
        staggerChildren: 0.05
      }
    },
    exit: {
      opacity: 0,
      y: -20,
      transition: { duration: 0.3 }
    }
  }), []);

  const itemVariants = useMemo(() => ({
    hidden: { opacity: 0, y: 15 },
    visible: { opacity: 1, y: 0 }
  }), []);

  const authTabs = useMemo(() => [
    { key: true, label: 'Login' },
    { key: false, label: 'Signup' }
  ], []);

  return (
    <div className="bg-background font-body text-on-background min-h-[100dvh] flex flex-col overflow-x-hidden relative">
      {/* Refresh Button */}
      <motion.button 
        whileTap={{ scale: 0.9 }}
        onClick={() => window.location.reload()}
        className="absolute top-6 right-6 w-10 h-10 bg-white/80 backdrop-blur-md rounded-full flex items-center justify-center shadow-xl border border-white/20 text-slate-400 hover:text-slate-900 transition-all z-[60]"
      >
        <span className="material-symbols-outlined text-[20px]">refresh</span>
      </motion.button>

      {/* Hero Visual Section */}
      <div className="relative h-[25dvh] min-h-[220px] w-full overflow-hidden flex items-center justify-center">
        <div className="absolute -top-20 -left-20 w-80 h-80 bg-primary-container/30 rounded-full blur-[80px]"></div>
        <div className="absolute top-40 -right-20 w-96 h-96 bg-tertiary-container/20 rounded-full blur-[100px]"></div>
        <motion.div 
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.8 }}
          className="z-10 text-center px-8"
        >
          <BrandLogo className="h-36 md:h-40 w-auto mx-auto mb-2" />

        </motion.div>
        <div className="absolute bottom-0 w-full h-24 bg-gradient-to-t from-background to-transparent"></div>
      </div>

      {/* Auth Container */}
      <main className="flex-grow px-6 -mt-6 relative z-20 pb-12">
        <div className="max-w-md mx-auto">
          {/* Tabs */}
          <div className="flex items-center justify-center gap-10 mb-8">
            {authTabs.map(({ key, label }) => (
              <button 
                key={label}
                onClick={() => setIsLogin(key)}
                className="relative py-2 focus:outline-none"
              >
                <span className={`font-headline text-xl font-black transition-colors duration-300 ${isLogin === key ? 'text-on-background' : 'text-outline-variant hover:text-outline'}`}>
                  {label}
                </span>
                {isLogin === key && (
                  <motion.div 
                    layoutId="activeTabIndicator"
                    className="absolute -bottom-1 left-0 right-0 h-1.5 bg-primary rounded-full"
                    transition={{ type: "spring", stiffness: 350, damping: 30 }}
                  />
                )}
              </button>
            ))}
          </div>

          {/* Auth Card with AnimatePresence for content switching */}
          <motion.div 
            className="bg-white rounded-[2.5rem] p-6 md:p-10 shadow-[0_40px_60px_rgba(47,50,58,0.08)] border border-outline-variant/5"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={isLogin ? 'login' : 'signup'}
                variants={containerVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                {isLogin ? (
                  <div className="login-content">
                    <motion.div variants={itemVariants} className="mb-8">
                      <h2 className="font-headline text-2xl font-black mb-1.5 text-on-surface tracking-tighter">Welcome Back</h2>
                      <p className="text-on-surface-variant text-sm font-semibold opacity-70">
                        Log in to your account with your phone number.
                      </p>
                    </motion.div>

                    <div className="space-y-6">
                      <motion.div variants={itemVariants} className="relative group">
                        <label className="block font-label text-[10px] font-black text-on-surface-variant uppercase tracking-[0.2em] mb-2.5 ml-1">Phone Number</label>
                        <div className={`flex items-center bg-surface-container-low rounded-2xl p-1 border border-slate-300 transition-all focus-within:bg-white focus-within:ring-2 ${loginPhone.length > 0 && !isLoginValid ? 'focus-within:ring-error/20 ring-error/10' : 'focus-within:ring-primary/20'}`}>
                          <div className="px-4 font-black text-on-surface text-sm">+91</div>
                          <input 
                            className="w-full bg-transparent border-none focus:ring-0 py-4 px-2 text-on-surface font-black placeholder:text-on-surface/30 placeholder:font-medium outline-none" 
                            placeholder="000 000 0000" 
                            type="tel"
                            maxLength={10}
                            disabled={loading}
                            value={loginPhone}
                            onChange={(e) => setLoginPhone(e.target.value.replace(/\D/g, ''))}
                          />
                          {loading && (
                            <div className="pr-4">
                              <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
                            </div>
                          )}
                        </div>
                        {loginPhone.length > 0 && !isLoginValid && (
                            <p className="text-[9px] text-error font-bold mt-2 ml-1 animate-pulse">Enter a valid 10-digit number</p>
                        )}
                        <p className="text-[10px] text-emerald-600 font-black mt-2.5 ml-1 flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[14px]" style={{ fontVariationSettings: "'FILL' 1" }}>chat</span>
                          OTP will be sent to WhatsApp
                        </p>
                      </motion.div>

                      {/* Button removed per user request for automatic flow */}
                      
                      {apiError && isLogin && (
                        <p className="text-[10px] text-error font-black text-center mt-2 animate-pulse">
                          {apiError === 'Your number is not registered' ? (
                            <span>
                              This number is not registered yet.
                              <button 
                                type="button"
                                onClick={() => {
                                  setSignupPhone(loginPhone);
                                  setIsLogin(false);
                                  setApiError('');
                                  setLastRequestedPhone('');
                                }} 
                                className="underline cursor-pointer hover:text-red-700 transition-colors ml-1 font-black"
                              >
                                [Sign Up Here]
                              </button>
                            </span>
                          ) : (
                            apiError
                          )}
                        </p>
                      )}
                      {apiError && isLogin && apiError !== 'Your number is not registered' && (
                        <button
                          type="button"
                          data-testid="retry-otp"
                          onClick={() => { setApiError(''); setLastRequestedPhone(''); }}
                          className="mx-auto mt-2 block text-[10px] font-black uppercase tracking-widest text-primary underline"
                        >
                          Try again
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="signup-content">
                    <motion.div variants={itemVariants} className="mb-8">
                      <h2 className="font-headline text-2xl font-black mb-1.5 text-on-surface tracking-tighter">Create Account</h2>
                      <p className="text-on-surface-variant text-sm font-semibold opacity-70">
                        Start your journey to pristine fabrics today.
                      </p>
                    </motion.div>
 
                    <div className="space-y-4">
                      <motion.div variants={itemVariants}>
                        <label className="block font-label text-[10px] font-black text-on-surface-variant uppercase tracking-[0.2em] mb-2.5 ml-1">Phone Number</label>
                        <div className={`flex items-center bg-surface-container-low rounded-2xl p-1 border border-slate-300 focus-within:bg-white focus-within:ring-2 ${signupPhone.length > 0 && signupPhone.length !== 10 ? 'focus-within:ring-error/20 ring-error/10' : 'focus-within:ring-primary/20'}`}>
                          <div className="px-4 font-black text-on-surface text-sm">+91</div>
                          <input 
                            className="w-full bg-transparent border-none focus:ring-0 py-4 px-2 text-on-surface font-black placeholder:text-on-surface/30 placeholder:font-medium outline-none" 
                            placeholder="000 000 0000" 
                            type="tel" 
                            maxLength={10}
                            disabled={loading}
                            value={signupPhone}
                            onChange={(e) => setSignupPhone(e.target.value.replace(/\D/g, ''))}
                          />
                          {loading && (
                            <div className="pr-4">
                              <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
                            </div>
                          )}
                        </div>
                        {signupPhone.length > 0 && signupPhone.length !== 10 && (
                            <p className="text-[9px] text-error font-bold mt-2 ml-1">Enter a valid 10-digit number</p>
                        )}
                        <p className="text-[10px] text-emerald-600 font-black mt-2.5 ml-1 flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[14px]" style={{ fontVariationSettings: "'FILL' 1" }}>chat</span>
                          OTP will be sent to WhatsApp
                        </p>
                      </motion.div>
 
                      {/* T&C Checkbox removed (moved to profile page) */}
 
                      {/* Button removed per user request for automatic flow */}
                      
                      {apiError && !isLogin && (
                        <>
                          <p className="text-[10px] text-error font-black text-center mt-4 animate-pulse">{apiError}</p>
                          <button
                            type="button"
                            data-testid="retry-otp"
                            onClick={() => { setApiError(''); setLastRequestedPhone(''); }}
                            className="mx-auto mt-2 block text-[10px] font-black uppercase tracking-widest text-primary underline"
                          >
                            Try again
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </motion.div>

          {/* Footer micro-copy removed */}
        </div>
      </main>

      {/* Background Decorative Elements */}
      <div className="fixed bottom-12 right-12 w-16 h-16 bg-primary-container/20 rounded-full blur-xl pointer-events-none"></div>
      <div className="fixed top-1/2 -left-8 w-24 h-24 bg-tertiary-container/10 rounded-full blur-2xl pointer-events-none"></div>
    </div>
  );
};

export default AuthPage;

