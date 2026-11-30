import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import VendorHeader from '../components/VendorHeader';
import { authApi } from '../../../lib/api';
import toast from 'react-hot-toast';
import ProfilePhoto from '../../../shared/components/ProfilePhoto';
import FieldLabel, { RequiredLegend } from '../../../shared/components/FieldLabel';
import StickyCta from '../../../shared/components/StickyCta';
import { GENDER_OPTIONS } from '../../../lib/profilePhoto';
import ThemedSelect from '../../../shared/components/ThemedSelect';

const EditProfile = () => {
    const navigate = useNavigate();
    const vendorDataRaw = localStorage.getItem('vendorData') || localStorage.getItem('user') || localStorage.getItem('userData') || '{}';
    const vendorData = JSON.parse(vendorDataRaw);
    const vData = vendorData.user || vendorData;
    const vendorId = vData._id || vData.id || null;

    // Seeded from the cached session, then replaced by the server's copy below.
    const initialFormData = useMemo(() => ({
        shopName: vData.shopDetails?.name || vData.displayName || '',
        ownerName: vData.ownerName || vData.displayName || '',
        email: vData.email || '',
        phone: vData.phone ? `+91 ${vData.phone}` : '',
        gender: vData.gender || '',
    }), [vData]);
    const [photoUser, setPhotoUser] = useState(vData);

    const [formData, setFormData] = useState(initialFormData);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (!vendorId) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await authApi.getProfile(vendorId);
                const u = res?.user || res;
                if (!u || cancelled) return;
                setFormData({
                    shopName: u.shopDetails?.name || u.displayName || '',
                    ownerName: u.ownerName || u.displayName || '',
                    email: u.email || '',
                    phone: u.phone ? `+91 ${u.phone}` : '',
                    gender: u.gender || ''
                });
                setPhotoUser(u);
            } catch (err) {
                console.error('Failed to load vendor profile:', err);
            }
        })();
        return () => { cancelled = true; };
    }, [vendorId]);

    const handleSave = async () => {
        if (!vendorId) return toast.error('No vendor session found');
        if (!formData.shopName.trim()) return toast.error('Shop name is required');
        if (!formData.ownerName.trim()) return toast.error('Owner name is required');
        if (formData.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) return toast.error('Enter a valid email address');
        try {
            setIsSaving(true);
            const updated = await authApi.updateProfile(vendorId, {
                displayName: formData.shopName.trim(),
                ownerName: formData.ownerName.trim(),
                email: formData.email.trim(),
                gender: formData.gender,
                shopDetails: { name: formData.shopName }
            });

            // Keep the cached session in step so other screens show the new name.
            try {
                const cached = JSON.parse(localStorage.getItem('vendorData') || '{}');
                localStorage.setItem('vendorData', JSON.stringify({ ...cached, ...(updated?.user || updated) }));
            } catch { /* cache refresh is best-effort */ }

            toast.success('Profile updated');
            navigate(-1);
        } catch (err) {
            console.error('Failed to save vendor profile:', err);
            toast.error(err.message || 'Could not save profile');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="bg-[#F8FAFC] text-[#1E293B] min-h-screen pb-32 font-sans">
            <VendorHeader title="Edit Profile" showBack={true} />

            <motion.main 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="max-w-xl mx-auto px-6 py-8"
            >
                <div className="bg-white rounded-3xl p-8 shadow-sm border border-slate-100 space-y-8">
                    <RequiredLegend />
                    {/* Profile Picture */}
                    <div className="flex flex-col items-center gap-4">
                        <ProfilePhoto user={photoUser} onUpdated={(u) => setPhotoUser((prev) => ({ ...prev, ...u }))} sizeClass="w-28 h-28" roundedClass="rounded-3xl" />
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Tap the pencil to change your photo</p>
                    </div>

                    <div className="space-y-6">
                        {/* Input Group */}
                        <div className="space-y-2">
                            <FieldLabel className="text-[11px] font-bold text-slate-400 uppercase tracking-widest px-1" required hint={"The name of your shop or workshop, shown to customers and admins."}>Shop Name</FieldLabel>
                            <input 
                                type="text" 
                                value={formData.shopName}
                                onChange={(e) => setFormData({...formData, shopName: e.target.value})}
                                className="w-full bg-slate-50 border border-slate-100 p-4 rounded-2xl focus:bg-white focus:ring-4 focus:ring-[#3D5AFE]/5 outline-none transition-all font-semibold text-slate-800"
                            />
                        </div>

                        <div className="space-y-2">
                            <FieldLabel className="text-[11px] font-bold text-slate-400 uppercase tracking-widest px-1" required hint={"The full name of the shop owner."}>Owner Name</FieldLabel>
                            <input 
                                type="text" 
                                value={formData.ownerName}
                                onChange={(e) => setFormData({...formData, ownerName: e.target.value})}
                                className="w-full bg-slate-50 border border-slate-100 p-4 rounded-2xl focus:bg-white focus:ring-4 focus:ring-[#3D5AFE]/5 outline-none transition-all font-semibold text-slate-800"
                            />
                        </div>

                        <div className="space-y-2">
                            <FieldLabel hint="Optional." className="text-[11px] font-bold text-slate-400 uppercase tracking-widest px-1">Gender</FieldLabel>
                            <ThemedSelect
  testId="gender-select"
  ariaLabel="Gender"
  value={formData.gender}
  onChange={(gender) => setFormData({ ...formData, gender })}
  options={GENDER_OPTIONS}
  placeholder="Select gender"
  className="w-full bg-slate-50 border border-slate-100 p-4 rounded-2xl focus:bg-white outline-none transition-all font-semibold"
/>
                        </div>

                        <div className="space-y-2">
                            <FieldLabel className="text-[11px] font-bold text-slate-400 uppercase tracking-widest px-1" hint={"Optional. Used for invoices and account updates."}>Email Address</FieldLabel>
                            <input 
                                type="email" 
                                value={formData.email}
                                onChange={(e) => setFormData({...formData, email: e.target.value})}
                                className="w-full bg-slate-50 border border-slate-100 p-4 rounded-2xl focus:bg-white focus:ring-4 focus:ring-[#3D5AFE]/5 outline-none transition-all font-semibold text-slate-800"
                            />
                        </div>

                        <div className="space-y-2">
                            <FieldLabel className="text-[11px] font-bold text-slate-400 uppercase tracking-widest px-1" hint={"This is your login number, so it cannot be changed here."}>Phone Number</FieldLabel>
                            <div className="relative">
                                <input 
                                    type="tel" 
                                    value={formData.phone}
                                    disabled
                                    className="w-full bg-slate-50 border border-slate-100 p-4 rounded-2xl font-semibold text-slate-400 cursor-not-allowed"
                                />
                                <span className="absolute right-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-300">lock</span>
                            </div>
                        </div>
                    </div>
                </div>

                <StickyCta>
                    <motion.button
                        whileTap={{ scale: 0.98 }}
                        onClick={handleSave}
                        disabled={isSaving}
                        className="w-full py-3.5 rounded-2xl bg-[#3D5AFE] text-white font-bold text-base shadow-xl shadow-[#3D5AFE]/20 flex items-center justify-center gap-3 hover:bg-[#304FFE] transition-all disabled:opacity-60"
                    >
                        <span>{isSaving ? 'Saving…' : 'Save Changes'}</span>
                        <span className="material-symbols-outlined text-[20px]">check</span>
                    </motion.button>
                </StickyCta>
            </motion.main>
        </div>
    );
};

export default EditProfile;
