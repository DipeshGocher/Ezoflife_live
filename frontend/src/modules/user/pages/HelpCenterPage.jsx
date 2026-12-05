import React, { useMemo, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { faqApi } from '../../../lib/api';
import SupportTicketModal from '../../../shared/components/SupportTicketModal';
import NotificationBubble from '../../../shared/components/NotificationBubble';
import { useSupportBadges } from '../../../shared/stores/supportBadgeStore';

const HelpCenterPage = () => {
    const navigate = useNavigate();
    // Replies from support that are waiting for this person (shown on the My Support Requests button).
    const { total: supportTotal } = useSupportBadges(!!localStorage.getItem('token'));
    const [faqs, setFaqs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedId, setExpandedId] = useState(null);
    const [showContactModal, setShowContactModal] = useState(false);
    
    // User Data for Auto-fill
    const userData = JSON.parse(
        localStorage.getItem('user') || 
        localStorage.getItem('userData') || 
        localStorage.getItem('vendorData') ||
        localStorage.getItem('supplierData') ||
        '{}'
    );
    const userId = userData._id || userData.id;

    const getRole = () => {
        const u = JSON.parse(localStorage.getItem('user') || localStorage.getItem('userData') || '{}');
        const v = JSON.parse(localStorage.getItem('vendorData') || '{}');
        const s = JSON.parse(localStorage.getItem('supplierData') || '{}');
        
        let role = u.role || '';
        if (!role && v.role) role = v.role;
        if (!role && v._id) role = 'Vendor';
        if (!role && s.role) role = s.role;
        if (!role && s._id) role = 'Supplier';
        return role || 'Customer';
    };
    const userRole = getRole();
    const normalisedRole = userRole.charAt(0).toUpperCase() + userRole.slice(1).toLowerCase();
    const supportRole = ['Vendor', 'Supplier'].includes(normalisedRole) ? normalisedRole : 'Customer';

    useEffect(() => {
        const fetchFaqs = async () => {
            try {
                const data = await faqApi.getAll();
                setFaqs(data);
            } catch (error) {
                console.error('Fetch FAQs Error:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchFaqs();
    }, []);

    const filteredFaqs = useMemo(() => {
        const currentRole = userRole.charAt(0).toUpperCase() + userRole.slice(1).toLowerCase(); // Normalize
        
        return faqs
            .filter(f => f.isActive !== false)
            .filter(f => !f.targetRole || f.targetRole === 'All' || f.targetRole === currentRole)
            .filter(f => 
                f.question.toLowerCase().includes(searchQuery.toLowerCase()) || 
                f.answer.toLowerCase().includes(searchQuery.toLowerCase())
            );
    }, [faqs, searchQuery, userRole]);

    const [playingId, setPlayingId] = useState(null);

    useEffect(() => {
        // Force body selection to be auto to prevent iframe click blocking
        document.body.style.userSelect = 'auto';
        document.body.style.webkitUserSelect = 'auto';
        document.body.style.touchAction = 'auto';
        return () => {
            document.body.style.userSelect = 'none';
            document.body.style.webkitUserSelect = 'none';
            document.body.style.touchAction = 'pan-x pan-y';
        };
    }, []);

    const getYouTubeId = (url) => {
        if (!url || typeof url !== 'string') return null;
        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
        const match = url.match(regExp);
        return (match && match[2].length === 11) ? match[2] : null;
    };

    const containerVariants = {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.1 } }
    };

    const itemVariants = {
        hidden: { y: 15, opacity: 0 },
        visible: { y: 0, opacity: 1, transition: { duration: 0.4 } }
    };

    return (
        <div className="bg-slate-50/50 text-slate-900 min-h-screen pb-32 font-body relative">
            <header className="px-6 pt-6 flex items-center mb-8">
                <div className="flex items-center gap-4">
                    <motion.button 
                        whileTap={{ scale: 0.9 }}
                        onClick={() => navigate(-1)}
                        className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-slate-900 border border-slate-100"
                    >
                        <span className="material-symbols-outlined text-xl">arrow_back</span>
                    </motion.button>
                    <div>
                        <h1 className="text-2xl font-black tracking-tighter leading-none">Help Center</h1>
                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-1">FAQs & Support Hub</p>
                    </div>
                </div>
            </header>

            <main className="px-6 max-w-2xl mx-auto">
                {/* Search */}
                <div className="relative mb-10">
                    <div className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-400">
                        <span className="material-symbols-outlined text-lg">search</span>
                    </div>
                    <input 
                        type="text"
                        placeholder="Search for answers..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-white rounded-[2rem] pl-14 pr-6 py-5 text-sm font-semibold border border-slate-200 shadow-sm focus:ring-2 focus:ring-slate-900/5 outline-none transition-all"
                    />
                </div>

                <motion.div 
                    variants={containerVariants}
                    initial="hidden"
                    animate="visible"
                    className="space-y-4"
                >
                    {loading ? (
                        <div className="py-20 text-center opacity-30 italic text-sm font-black uppercase tracking-widest">Loading solutions...</div>
                    ) : filteredFaqs.map((faq) => {
                        const isOpen = expandedId === faq._id;
                        const vId = getYouTubeId(faq.youtubeUrl);
                        const isThisPlaying = playingId === faq._id;

                        return (
                            <div 
                                key={faq._id}
                                className={`bg-white rounded-[2rem] border transition-all ${isOpen ? 'border-slate-900/10 shadow-lg' : 'border-slate-200/50 shadow-sm'}`}
                            >
                                <button 
                                    onClick={() => {
                                        setExpandedId(isOpen ? null : faq._id);
                                        setPlayingId(null);
                                    }}
                                    className="w-full px-6 pt-5 pb-2 flex items-center justify-between text-left"
                                >
                                    <div className="flex-1 pr-4">
                                        <span className="text-[9px] font-black tracking-[0.2em] text-slate-400 uppercase block mb-1">{faq.category}</span>
                                        <span className="text-sm font-black text-slate-900 leading-tight">{faq.question}</span>
                                    </div>
                                    <span className={`material-symbols-outlined text-slate-300 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}>
                                        expand_more
                                    </span>
                                </button>
                                {isOpen && (
                                    <div className="overflow-hidden pointer-events-auto relative z-[100]">
                                        <div className="px-6 pb-6 border-t border-slate-50 pt-1 space-y-3">
                                            <div 
                                                className="text-xs font-medium text-slate-600 leading-relaxed rich-text-content break-words"
                                                dangerouslySetInnerHTML={{ __html: faq.answer }}
                                            />
                                            {vId && (
                                                <div className="space-y-3">
                                                    {isThisPlaying && (
                                                        <button 
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPlayingId(null);
                                                            }}
                                                            className="w-full py-2 bg-slate-900 text-white text-[8px] font-black uppercase tracking-[0.2em] rounded-lg mb-2 shadow-lg"
                                                        >
                                                            Close Tutorial [X]
                                                        </button>
                                                    )}
                                                        {(() => {
                                                            const match = faq.youtubeUrl?.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/);
                                                            const videoId = (match && match[2].length === 11) ? match[2] : null;
                                                            
                                                            if (isThisPlaying) {
                                                                return (
                                                                    <div key="playing" className="aspect-video rounded-2xl overflow-hidden bg-slate-900 shadow-inner relative z-[9999] pointer-events-auto group/player">
                                                                        <iframe 
                                                                            id={`player-${faq._id}`}
                                                                            src={`https://www.youtube.com/embed/${videoId}?autoplay=1&enablejsapi=1&rel=0&modestbranding=1`}
                                                                            className="w-full h-full pointer-events-none"
                                                                            frameBorder="0"
                                                                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                                                            allowFullScreen
                                                                        />
                                                                        {/* The Magic Overlay */}
                                                                        <div 
                                                                            className="absolute inset-0 z-[10000] cursor-pointer"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                const iframe = document.getElementById(`player-${faq._id}`);
                                                                                if (iframe) {
                                                                                    // Toggle logic: we send both but YouTube handles state
                                                                                    // Since we don't know state, we alternate or just send pause if playing
                                                                                    // A better way is to toggle a local state
                                                                                    const isCurrentlyPaused = e.currentTarget.getAttribute('data-paused') === 'true';
                                                                                    if (isCurrentlyPaused) {
                                                                                        iframe.contentWindow.postMessage('{"event":"command","func":"playVideo","args":""}', '*');
                                                                                        e.currentTarget.setAttribute('data-paused', 'false');
                                                                                    } else {
                                                                                        iframe.contentWindow.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
                                                                                        e.currentTarget.setAttribute('data-paused', 'true');
                                                                                    }
                                                                                }
                                                                            }}
                                                                        />
                                                                        {/* Visual indicator for pause state on the overlay */}
                                                                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-0 group-active/player:opacity-100 transition-opacity">
                                                                            <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                                                                                <span className="material-symbols-outlined text-white text-4xl">touch_app</span>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            }

                                                        return (
                                                            <div 
                                                                key="preview"
                                                                className="aspect-video rounded-2xl overflow-hidden bg-slate-900 shadow-inner relative z-[30] cursor-pointer group"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setPlayingId(faq._id);
                                                                }}
                                                            >
                                                                <div className="relative w-full h-full">
                                                                    {videoId ? (
                                                                        <img 
                                                                            src={`https://img.youtube.com/vi/${videoId}/mqdefault.jpg`}
                                                                            alt="Video Preview"
                                                                            className="w-full h-full object-cover opacity-60 group-hover:opacity-80 transition-all"
                                                                        />
                                                                    ) : (
                                                                        <div className="w-full h-full bg-slate-800 flex items-center justify-center">
                                                                            <span className="material-symbols-outlined text-white/20 text-4xl">play_circle</span>
                                                                        </div>
                                                                    )}
                                                                    <div className="absolute inset-0 flex items-center justify-center">
                                                                        <div className="w-16 h-16 rounded-full bg-red-600 text-white flex items-center justify-center shadow-2xl group-hover:scale-110 transition-transform">
                                                                            <span className="material-symbols-outlined text-3xl">play_arrow</span>
                                                                        </div>
                                                                    </div>
                                                                    <div className="absolute bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black/80 to-transparent">
                                                                        <span className="text-[10px] font-black uppercase text-white tracking-widest">Tap to start tutorial</span>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })()}
                                                    <button 
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            window.open(faq.youtubeUrl, '_blank');
                                                        }}
                                                        className="w-full py-3 bg-red-50 text-red-600 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 border border-red-100 hover:bg-red-100 transition-all"
                                                    >
                                                        <span className="material-symbols-outlined text-sm">open_in_new</span>
                                                        Watch on YouTube App
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {!loading && (
                        <motion.div variants={itemVariants} className="pt-10 pb-20 text-center space-y-6">
                            <div className="w-px h-12 bg-slate-200 mx-auto" />
                            <div className="space-y-2">
                                <h3 className="text-xl font-black tracking-tighter uppercase">Still Need Help?</h3>
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-relaxed">
                                    If you couldn't find your answer above, <br/>reach out to our support team.
                                </p>
                            </div>
                            <button 
                                onClick={() => setShowContactModal(true)}
                                className="inline-flex items-center gap-3 bg-slate-900 text-white px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl shadow-slate-900/20 active:scale-95 transition-all"
                            >
                                <span className="material-symbols-outlined text-sm">support_agent</span>
                                Contact Us
                            </button>
                            <button
                                type="button"
                                data-testid="my-support-requests"
                                onClick={() => navigate('/user/support/tickets')}
                                className="relative inline-flex items-center gap-3 bg-white text-slate-900 border border-slate-200 px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest active:scale-95 transition-all"
                            >
                                <span className="material-symbols-outlined text-sm">forum</span>
                                My Support Requests
                                <NotificationBubble inline count={supportTotal} label="new support reply" />
                            </button>
                        </motion.div>
                    )}
                </motion.div>
            </main>

            {/* Contact Modal */}
            <SupportTicketModal
                open={showContactModal}
                onClose={() => setShowContactModal(false)}
                userId={userId}
                role={supportRole}
                senderName={userData.name}
                senderPhone={userData.phone}
            />
        </div>
    );
};

export default HelpCenterPage;
