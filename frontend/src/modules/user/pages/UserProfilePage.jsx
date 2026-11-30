import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { authApi, geofenceApi } from '../../../lib/api';
import { useLocationStore } from '../../../shared/stores/locationStore';
import { locationService } from '../../../lib/locationService';
import { NO_LOCATION, hasLocation } from '../../../lib/addressUtils';
import ProfilePhoto from '../../../shared/components/ProfilePhoto';
import FieldLabel from '../../../shared/components/FieldLabel';
import StickyCta from '../../../shared/components/StickyCta';
import { GENDER_OPTIONS, syncStoredUser } from '../../../lib/profilePhoto';
import ThemedSelect from '../../../shared/components/ThemedSelect';


const UserProfilePage = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('user') || '{}'));
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    displayName: user.displayName || '',
    email: user.email || '',
    phone: user.phone || '',
    gender: user.gender || '',
    paymentDetails: {
      upi: user.paymentDetails?.upi || '',
      card: user.paymentDetails?.card || ''
    }
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const userId = user._id || user.id;
        if (userId) {
          const freshUser = await authApi.getProfile(userId);
          if (freshUser && (freshUser._id || freshUser.id)) {
            localStorage.setItem('user', JSON.stringify(freshUser));
            setUser(freshUser);
            setFormData(prev => ({
              ...prev,
              displayName: freshUser.displayName || prev.displayName,
              email: freshUser.email || prev.email,
              phone: freshUser.phone || prev.phone,
              gender: freshUser.gender || prev.gender,
              paymentDetails: {
                upi: freshUser.paymentDetails?.upi || prev.paymentDetails?.upi || '',
                card: freshUser.paymentDetails?.card || prev.paymentDetails?.card || ''
              }
            }));
          }
        }
      } catch (err) {
        console.error('Failed to sync profile on mount:', err);
      }
    };
    fetchProfile();
  }, []);

  // The photo is changed from its own pencil button (ProfilePhoto), not through this form.
  const handlePhotoUpdated = (updated) => {
    setUser(prev => ({ ...prev, ...updated }));
  };

  const handleSave = async () => {
    try {
      setLoading(true);
      const userId = user._id || user.id;
      if (!userId) throw new Error('User not found');

      if (!formData.displayName.trim()) { toast.error('Full name is required'); setLoading(false); return; }
      if (formData.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) { toast.error('Enter a valid email address'); setLoading(false); return; }

      const { phone: _phone, ...editable } = formData; // login number cannot be changed here
      const updatedUser = await authApi.updateProfile(userId, { ...editable, displayName: formData.displayName.trim(), email: formData.email.trim() });
      localStorage.setItem('user', JSON.stringify(updatedUser));
      syncStoredUser(updatedUser);
      setUser(updatedUser);
      setIsEditing(false);
      toast.success('Profile updated successfully');
    } catch (err) {
      toast.error(err.message || 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  };

  const handleSetDefault = async (addrId) => {
    try {
      setLoading(true);
      const userId = user._id || user.id;
      if (!userId) throw new Error('User not found');

      const targetAddress = user.addresses?.find(a => (a._id || a.id) === addrId);
      if (!targetAddress) {
        toast.error('Address not found');
        return;
      }

      const updatedList = (user.addresses || []).map(a => ({
        ...a,
        isDefault: (a._id || a.id) === addrId
      }));

      const updatedUser = await authApi.updateProfile(userId, {
        addresses: updatedList,
        address: targetAddress.address,
        city: targetAddress.city || '',
        pincode: targetAddress.pincode || '',
        location: hasLocation(targetAddress.location) ? targetAddress.location : NO_LOCATION
      });

      localStorage.setItem('user', JSON.stringify(updatedUser));
      setUser(updatedUser);

      // Sync default address to useLocationStore and check geofence
      let finalLat = targetAddress.location?.lat || 0;
      let finalLng = targetAddress.location?.lng || 0;
      
      if (!finalLat && !finalLng && targetAddress.address) {
        try {
          const coords = await locationService.geocodeAddress(targetAddress.address);
          if (coords) {
            finalLat = coords.lat;
            finalLng = coords.lng;
          }
        } catch (e) {
          console.error('[Geocoding] Error during default address change:', e);
        }
      }

      if (!finalLat && !finalLng && targetAddress.pincode) {
        try {
          const coords = await locationService.geocodeAddress(targetAddress.pincode + ", India");
          if (coords) {
            finalLat = coords.lat;
            finalLng = coords.lng;
          }
        } catch (e) {
          console.error('[Geocoding] Pincode sync failed:', e);
        }
      }

      useLocationStore.getState().setLocation({
        fullAddress: targetAddress.address,
        city: targetAddress.city || '',
        area: targetAddress.type || 'HOME',
        lat: finalLat,
        lng: finalLng
      });

      // Update pickup_address in localStorage for order/checkout flow consistency
      const pickupAddressObj = {
        id: targetAddress._id || targetAddress.id,
        type: (targetAddress.type || 'HOME').toUpperCase(),
        address: targetAddress.address,
        location: { lat: finalLat, lng: finalLng },
        isDefault: true
      };
      localStorage.setItem('pickup_address', JSON.stringify(pickupAddressObj));

      if (finalLat && finalLng) {
        try {
          const zoneInfo = await geofenceApi.checkAvailability(finalLat, finalLng);
          if (zoneInfo.available) {
            useLocationStore.getState().setZoneData({
              name: zoneInfo.name,
              pricingFactor: zoneInfo.pricingFactor,
              platformMultiplier: zoneInfo.platformMultiplier,
              minPlatformFee: zoneInfo.minPlatformFee,
              maxPlatformFee: zoneInfo.maxPlatformFee,
              expressMultiplier: zoneInfo.expressMultiplier,
              heritageMultiplier: zoneInfo.heritageMultiplier
            });
          } else {
            useLocationStore.getState().setZoneData({ name: null, pricingFactor: 1, allowDiscount: false, platformMultiplier: 0, minPlatformFee: 0, maxPlatformFee: null, expressMultiplier: 1, heritageMultiplier: 1 });
          }
        } catch (zoneErr) {
          console.error('[Geofence] Error checking availability during default set:', zoneErr);
        }
      } else {
        useLocationStore.getState().setZoneData({ name: null, pricingFactor: 1, allowDiscount: false, platformMultiplier: 0, expressMultiplier: 1, heritageMultiplier: 1 });
      }

      toast.success('Default address updated!');
    } catch (err) {
      toast.error(err.message || 'Failed to set default address');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="text-slate-900 min-h-screen pb-20 font-sans bg-slate-50/50"
    >
      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        
        {/* UNIFIED PROFILE BOX */}
        <div className="bg-white rounded-[2rem] border border-slate-100 shadow-xl shadow-slate-200/50 overflow-hidden relative">
          {!isEditing ? (
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setIsEditing(true)}
              className="absolute top-4 right-4 bg-slate-950 text-white px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest shadow-lg z-10"
            >
              MANAGE PROFILE
            </motion.button>
          ) : (
            <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
               <button onClick={() => setIsEditing(false)} className="text-[8px] font-black text-slate-400 uppercase">Cancel</button>
               <button onClick={handleSave} disabled={loading} className="text-[8px] font-black text-white bg-slate-950 border border-slate-950 px-2 py-1 rounded-lg">{loading ? '...' : 'SAVE'}</button>
            </div>
          )}
          
          {/* 1. USER INFO SECTION (TOP OF BOX) */}
          <section className="p-6 border-b border-slate-50 flex flex-col items-start space-y-4">
            <ProfilePhoto user={user} onUpdated={handlePhotoUpdated} sizeClass="w-20 h-20" roundedClass="rounded-[1.8rem]" />

            <div className="w-full space-y-5">
              {isEditing ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <FieldLabel as="p" required hint="Your name as it should appear on orders and invoices." className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Full Name</FieldLabel>
                    <input type="text" value={formData.displayName} onChange={(e) => setFormData({...formData, displayName: e.target.value})} className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3.5 text-xs font-black text-slate-900 outline-none focus:bg-white focus:border-slate-950 transition-all" />
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    <div className="space-y-1">
                      <FieldLabel as="p" hint="This is your login number, so it cannot be changed here." className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Phone</FieldLabel>
                      <input type="tel" value={formData.phone} readOnly title="Your login number can't be changed here" className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3.5 text-xs font-black text-slate-400 outline-none cursor-not-allowed" />
                    </div>
                    <div className="space-y-1">
                      <FieldLabel as="p" hint="Optional. We use it to send invoices and account updates." className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Email</FieldLabel>
                      <input type="email" value={formData.email} onChange={(e) => setFormData({...formData, email: e.target.value})} className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3.5 text-xs font-black text-slate-900 outline-none" />
                    </div>
                    <div className="space-y-1">
                      <FieldLabel as="p" hint="Optional." className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Gender</FieldLabel>
                      <ThemedSelect
  testId="gender-select"
  ariaLabel="Gender"
  value={formData.gender}
  onChange={(gender) => setFormData({ ...formData, gender })}
  options={GENDER_OPTIONS}
  placeholder="Select gender"
  className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3.5 text-xs font-black text-slate-900 outline-none"
/>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Full Name</p>
                    <h2 className="text-xl font-black tracking-tight text-slate-950 ml-1">{user.displayName || 'Guest User'}</h2>
                  </div>
                  
                  <div className="grid grid-cols-1 gap-4 pt-1">
                    <div className="space-y-1">
                      <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Phone Number</p>
                      <div className="flex items-center gap-2 text-slate-950 font-black text-[11px] ml-1">
                        <span className="material-symbols-outlined text-[14px] text-slate-950" style={{ fontVariationSettings: "'FILL' 1" }}>verified</span>
                        <span>+91 {user.phone}</span>
                      </div>
                    </div>
                    
                    <div className="space-y-1">
                      <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Email Address</p>
                      <p className="text-[11px] font-black text-slate-950 ml-1 lowercase">{user.email || 'No email added'}</p>
                    </div>

                    {user.gender && (
                      <div className="space-y-1">
                        <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Gender</p>
                        <p className="text-[11px] font-black text-slate-950 ml-1" data-testid="gender-view">{user.gender}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 2. ADDRESS BOOK SECTION */}
          <section className="p-5 border-b border-slate-50 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-slate-400 text-lg">location_on</span>
                <h3 className="text-[10px] font-black text-slate-950 uppercase tracking-widest">Saved Addresses</h3>
              </div>
              {isEditing && (
                <button
                  onClick={() => navigate('/user/profile/addresses')}
                  className="text-[8px] font-black text-white uppercase border border-slate-950 bg-slate-950 px-3 py-1.5 rounded-lg hover:bg-slate-800 transition-all"
                >
                  ADD / EDIT
                </button>
              )}
            </div>
            <div className="space-y-2.5">
              {(user.addresses && user.addresses.length > 0) ? (
                user.addresses.map((addr, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 bg-slate-50/50 p-3 rounded-2xl border border-slate-100/50">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="material-symbols-outlined text-slate-400 text-base mt-0.5 shrink-0">
                        {addr.type === 'Home' ? 'home' : addr.type === 'Office' ? 'work' : 'push_pin'}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest leading-none">{addr.type}</p>
                          {addr.isDefault && (
                            <span className="bg-slate-950 text-white border border-slate-950 text-[7px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded">Default</span>
                          )}
                        </div>
                        <p className="text-[11px] font-bold text-slate-900 truncate leading-tight mt-1">
                          {addr.address}
                          {addr.city && !addr.address.includes(addr.city) ? `, ${addr.city}` : ''}
                          {addr.pincode && !addr.address.includes(addr.pincode) ? ` - ${addr.pincode}` : ''}
                        </p>
                      </div>
                    </div>
                    {isEditing && !addr.isDefault && (
                      <button
                        onClick={() => handleSetDefault(addr._id || addr.id)}
                        disabled={loading}
                        className="text-[8px] font-black text-slate-950 bg-white border border-slate-200 px-2.5 py-1.5 rounded-lg active:scale-95 transition-all uppercase tracking-wider shrink-0 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Set Default
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-[9px] font-black text-slate-300 uppercase tracking-widest text-center py-2">No addresses saved</p>
              )}
            </div>
          </section>



          {/* 4. APP SETTINGS SECTION */}
          <section className="divide-y divide-slate-50 bg-slate-50/20">
            {[
              { label: 'Privacy Policy', icon: 'security', path: '/user/privacy?role=customer' },
              { label: 'Terms & Conditions', icon: 'description', path: '/user/terms?role=customer' }
            ].map((link, i) => (
              <div key={i} onClick={() => navigate(link.path)} className="px-6 py-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all group">
                <div className="flex items-center gap-3">
                  <span className="material-symbols-outlined text-slate-400 text-lg group-hover:text-slate-950 transition-colors">{link.icon}</span>
                  <span className="text-[10px] font-black text-slate-900 uppercase tracking-widest">{link.label}</span>
                </div>
                <span className="material-symbols-outlined text-slate-300 text-sm">arrow_forward_ios</span>
              </div>
            ))}
          </section>
        </div>

        {/* LOGOUT ACTION: always on screen, above the bottom navigation */}
        <StickyCta maxWidth="max-w-md">
          <button
            onClick={() => {
              useLocationStore.getState().clearLocation();
              localStorage.clear();
              navigate('/user/auth');
              toast.success('Logged out successfully');
            }}
            className="w-full py-3.5 bg-rose-50 border border-rose-100 rounded-[1.8rem] text-[10px] font-black text-rose-500 uppercase tracking-[0.2em] flex items-center justify-center gap-3 active:scale-95 transition-all"
          >
            <span className="material-symbols-outlined text-lg">logout</span>
            Logout
          </button>
        </StickyCta>

        {/* VERSION INFO */}
        <div className="text-center pb-6">
          <p className="text-[8px] font-black text-slate-200 uppercase tracking-[0.6em]">SPINZYT • VERSION 2.4.0</p>
        </div>
      </main>
    </motion.div>
  );
};

export default UserProfilePage;
