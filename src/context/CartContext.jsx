import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const CartContext = createContext(null);
const CART_STORAGE_KEY = 'philux_cart_v1';

export const parseNumericPrice = (priceStr) => {
    if (!priceStr) return 0;
    const cleaned = String(priceStr).replace(/[^0-9.]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
};

export const formatNaira = (amount) => {
    if (!amount || isNaN(amount)) return '₦0';
    return `₦${Number(amount).toLocaleString('en-NG')}`;
};

export const CartProvider = ({ children }) => {
    const [items, setItems] = useState([]);
    const [isCartOpen, setIsCartOpen] = useState(false);
    const [toast, setToast] = useState(null);
    const [hydrated, setHydrated] = useState(false);

    // Load cart from localStorage on mount
    useEffect(() => {
        try {
            const raw = localStorage.getItem(CART_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    setItems(parsed);
                }
            }
        } catch (e) {
            console.warn('Could not load saved cart:', e);
        } finally {
            setHydrated(true);
        }
    }, []);

    // Persist cart changes
    useEffect(() => {
        if (!hydrated) return;
        try {
            localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
        } catch (e) {
            console.warn('Could not save cart:', e);
        }
    }, [items, hydrated]);

    const showToast = useCallback((productName) => {
        setToast({ name: productName, id: Date.now() });
    }, []);

    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), 3200);
        return () => clearTimeout(timer);
    }, [toast]);

    const addToCart = useCallback((product, qty = 1) => {
        if (!product) return;
        const unitPrice = parseNumericPrice(product.price);
        setItems((prev) => {
            const existing = prev.find((item) => item.id === product.id);
            if (existing) {
                return prev.map((item) =>
                    item.id === product.id
                        ? { ...item, quantity: item.quantity + qty }
                        : item
                );
            }
            return [
                ...prev,
                {
                    id: product.id,
                    name: product.name,
                    slug: product.slug,
                    category: product.category || 'Security Equipment',
                    priceLabel: product.price || 'Contact for Price',
                    unitPrice,
                    img: product.img || '/images/cctv_surveillance.webp',
                    quantity: qty,
                },
            ];
        });
        showToast(product.name);
    }, [showToast]);

    const updateQuantity = useCallback((id, nextQty) => {
        if (nextQty <= 0) {
            setItems((prev) => prev.filter((item) => item.id !== id));
            return;
        }
        setItems((prev) =>
            prev.map((item) =>
                item.id === id ? { ...item, quantity: nextQty } : item
            )
        );
    }, []);

    const removeFromCart = useCallback((id) => {
        setItems((prev) => prev.filter((item) => item.id !== id));
    }, []);

    const clearCart = useCallback(() => {
        setItems([]);
    }, []);

    const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const hasUnpricedItems = items.some((item) => item.unitPrice === 0);

    return (
        <CartContext.Provider
            value={{
                items,
                isCartOpen,
                setIsCartOpen,
                openCart: () => setIsCartOpen(true),
                closeCart: () => setIsCartOpen(false),
                toast,
                setToast,
                addToCart,
                updateQuantity,
                removeFromCart,
                clearCart,
                totalItems,
                cartCount: totalItems,
                subtotal,
                hasUnpricedItems,
            }}
        >
            {children}
        </CartContext.Provider>
    );
};

export const useCart = () => {
    const ctx = useContext(CartContext);
    if (!ctx) {
        throw new Error('useCart must be used within a CartProvider');
    }
    return ctx;
};
