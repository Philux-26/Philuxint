import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
    ShoppingBag,
    Store,
    MessageCircle,
    Globe,
    Download,
    X,
    Share,
    PlusSquare,
    Smartphone
} from 'lucide-react';
import { useCart } from '../context/CartContext';

const INSTALL_DISMISS_KEY = 'philux_pwa_install_dismissed_at';

export const PwaInstallBanner = ({ isStandalone }) => {
    const router = useRouter();
    const { cartCount } = useCart();
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [isIos, setIsIos] = useState(false);
    const [showIosGuide, setShowIosGuide] = useState(false);
    const [dismissed, setDismissed] = useState(true);
    const [isReadyToShow, setIsReadyToShow] = useState(false);

    useEffect(() => {
        if (typeof window === 'undefined' || isStandalone) return;

        // Check if recently dismissed (7-day cooldown)
        try {
            const dismissedAt = localStorage.getItem(INSTALL_DISMISS_KEY);
            if (dismissedAt && Date.now() - Number(dismissedAt) < 7 * 24 * 60 * 60 * 1000) {
                setDismissed(true);
                return;
            }
        } catch {
            // ignore storage errors
        }

        setDismissed(false);

        const ua = window.navigator.userAgent || '';
        const iOSDevice = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
        setIsIos(iOSDevice);

        const delayTimer = setTimeout(() => setIsReadyToShow(true), 1500);

        const handleBeforeInstall = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
        };

        const handleAppInstalled = () => {
            setDeferredPrompt(null);
            setDismissed(true);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstall);
        window.addEventListener('appinstalled', handleAppInstalled);

        return () => {
            clearTimeout(delayTimer);
            window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, [isStandalone]);

    const handleInstallClick = async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            if (choice?.outcome === 'accepted') {
                setDismissed(true);
            }
            setDeferredPrompt(null);
        } else if (isIos) {
            setShowIosGuide((prev) => !prev);
        }
    };

    const handleDismiss = () => {
        setDismissed(true);
        try {
            localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
        } catch {
            // ignore
        }
    };

    // Show floating bottom popup on /shop when not already installed
    if (isStandalone || dismissed || !isReadyToShow || router.pathname !== '/shop') return null;
    if (!deferredPrompt && !isIos) return null;

    return (
        <div
            className={`pwa-install-banner pwa-install-floating ${cartCount > 0 ? 'has-cart-fab' : ''}`}
            role="dialog"
            aria-label="Install Philux Shop App"
        >
            <div className="pwa-install-inner">
                <div className="pwa-install-left">
                    <div className="pwa-install-icon-box">
                        <img src="/icons/icon-192.png" alt="Philux Shop App" />
                    </div>
                    <div className="pwa-install-copy">
                        <strong>Philux Shop App</strong>
                        <span>1-tap store &amp; cart on your phone</span>
                    </div>
                </div>

                <div className="pwa-install-actions">
                    <button
                        type="button"
                        className="pwa-install-cta"
                        onClick={handleInstallClick}
                    >
                        <Download size={14} />
                        {isIos ? 'Install' : 'Install'}
                    </button>
                    <button
                        type="button"
                        className="pwa-install-dismiss"
                        onClick={handleDismiss}
                        aria-label="Dismiss install prompt"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>

            {isIos && showIosGuide && (
                <div className="pwa-ios-guide">
                    <div className="pwa-ios-step">
                        <Smartphone size={15} className="text-red" />
                        <span>
                            1. Tap the <strong>Share</strong> icon <Share size={13} style={{ display: 'inline', verticalAlign: 'middle' }} /> at the bottom of Safari.
                        </span>
                    </div>
                    <div className="pwa-ios-step">
                        <PlusSquare size={15} className="text-red" />
                        <span>
                            2. Scroll down and tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
};

export const PwaTopBar = () => {
    const { cartCount, openCart } = useCart();

    return (
        <header className="pwa-app-topbar">
            <Link href="/shop" className="pwa-topbar-brand">
                <img src="/logo.png" alt="Philux" className="pwa-topbar-logo" />
                <div className="pwa-topbar-title-group">
                    <span className="pwa-topbar-title">Philux Shop</span>
                    <span className="pwa-topbar-sub">Security &amp; Solar Store</span>
                </div>
            </Link>

            <button
                type="button"
                className="pwa-topbar-cart-btn"
                onClick={openCart}
                aria-label="Open Cart"
            >
                <ShoppingBag size={20} />
                <span>Cart</span>
                {cartCount > 0 && <span className="pwa-cart-pill">{cartCount}</span>}
            </button>
        </header>
    );
};

export const PwaBottomNav = () => {
    const router = useRouter();
    const { cartCount, openCart } = useCart();

    return (
        <nav className="pwa-bottom-nav" aria-label="App Navigation">
            <Link
                href="/shop"
                className={`pwa-nav-item ${router.pathname === '/shop' ? 'active' : ''}`}
            >
                <Store size={20} />
                <span>Shop</span>
            </Link>

            <button
                type="button"
                className="pwa-nav-item"
                onClick={openCart}
            >
                <div className="pwa-nav-icon-wrap">
                    <ShoppingBag size={20} />
                    {cartCount > 0 && <span className="pwa-nav-badge">{cartCount}</span>}
                </div>
                <span>Cart</span>
            </button>

            <a
                href="https://wa.me/2347060646045?text=Hello%20Philux%20International%2C%20I%20need%20assistance%20from%20the%20Philux%20Shop%20App."
                target="_blank"
                rel="noopener noreferrer"
                className="pwa-nav-item"
            >
                <MessageCircle size={20} />
                <span>WhatsApp</span>
            </a>

            <Link
                href="/"
                className={`pwa-nav-item ${router.pathname === '/' ? 'active' : ''}`}
            >
                <Globe size={20} />
                <span>Main Site</span>
            </Link>
        </nav>
    );
};
