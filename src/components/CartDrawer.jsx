import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ShoppingBag, Plus, Minus, Trash2, MessageSquare, MapPin } from 'lucide-react';
import { useCart, formatNaira } from '../context/CartContext';

const WHATSAPP_NUMBER = '2347060646045';

export const CartDrawer = () => {
    const {
        items,
        isCartOpen,
        setIsCartOpen,
        toast,
        setToast,
        updateQuantity,
        removeFromCart,
        clearCart,
        totalItems,
        subtotal,
        hasUnpricedItems,
    } = useCart();

    const [deliveryNote, setDeliveryNote] = useState('');

    useEffect(() => {
        const handleKey = (e) => {
            if (e.key === 'Escape' && isCartOpen) {
                setIsCartOpen(false);
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [isCartOpen, setIsCartOpen]);

    const buildWhatsAppCheckoutUrl = () => {
        const lines = items.map((item, idx) => {
            const lineTotal = item.unitPrice > 0
                ? formatNaira(item.unitPrice * item.quantity)
                : 'Quote Needed';
            return `${idx + 1}. ${item.name} × ${item.quantity} (${item.priceLabel}) — ${lineTotal}`;
        });

        const totalLine = hasUnpricedItems
            ? `Estimated Subtotal: ${formatNaira(subtotal)} (+ unpriced items)`
            : `Total Order Value: ${formatNaira(subtotal)}`;

        const locationLine = deliveryNote.trim()
            ? `\nDelivery Location / Note: ${deliveryNote.trim()}`
            : '';

        const message = `Hello Philux International, I would like to place an order from the Philux Shop:\n\n${lines.join('\n')}\n\n${totalLine}${locationLine}\n\nPlease confirm availability and send invoice/payment details.`;
        return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    };

    return (
        <>
            {/* Added-to-cart Toast Notification */}
            <AnimatePresence>
                {toast && !isCartOpen && (
                    <motion.div
                        key={toast.id}
                        className="philux-cart-toast"
                        initial={{ opacity: 0, y: 24, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 16, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                    >
                        <div className="philux-cart-toast-info">
                            <span className="philux-cart-toast-dot" />
                            <span>
                                Added <strong>{toast.name}</strong> to cart
                            </span>
                        </div>
                        <button
                            type="button"
                            className="philux-cart-toast-btn"
                            onClick={() => {
                                setToast(null);
                                setIsCartOpen(true);
                            }}
                        >
                            View Cart ({totalItems})
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Slide-Over Cart Drawer */}
            <AnimatePresence>
                {isCartOpen && (
                    <motion.div
                        className="cart-drawer-backdrop"
                        data-lenis-prevent="true"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setIsCartOpen(false)}
                    >
                        <motion.aside
                            className="cart-drawer-panel"
                            data-lenis-prevent="true"
                            initial={{ x: '100%' }}
                            animate={{ x: 0 }}
                            exit={{ x: '100%' }}
                            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
                            onClick={(e) => e.stopPropagation()}
                            aria-label="Shopping Cart"
                        >
                            {/* Drawer Header */}
                            <div className="cart-drawer-header">
                                <div className="cart-drawer-title-wrap">
                                    <ShoppingBag size={20} className="text-red" />
                                    <h3>Your Cart ({totalItems})</h3>
                                </div>
                                <div className="cart-drawer-header-actions">
                                    {items.length > 0 && (
                                        <button
                                            type="button"
                                            className="cart-clear-btn"
                                            onClick={clearCart}
                                        >
                                            Clear
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="cart-close-btn"
                                        onClick={() => setIsCartOpen(false)}
                                        aria-label="Close cart"
                                    >
                                        <X size={20} />
                                    </button>
                                </div>
                            </div>

                            {/* Drawer Body */}
                            <div className="cart-drawer-body" data-lenis-prevent="true">
                                {items.length === 0 ? (
                                    <div className="cart-empty-state">
                                        <div className="cart-empty-icon">
                                            <ShoppingBag size={36} />
                                        </div>
                                        <h4>Your Philux Cart is empty</h4>
                                        <p>
                                            Tap <strong>Add to Cart</strong> on any CCTV camera, tracker, solar inverter, or security kit to bundle your order.
                                        </p>
                                        <button
                                            type="button"
                                            className="cart-continue-btn"
                                            onClick={() => setIsCartOpen(false)}
                                        >
                                            Browse Equipment
                                        </button>
                                    </div>
                                ) : (
                                    <ul className="cart-items-list">
                                        {items.map((item) => (
                                            <li key={item.id} className="cart-item-row">
                                                <img
                                                    src={item.img}
                                                    alt={item.name}
                                                    className="cart-item-thumb"
                                                />
                                                <div className="cart-item-info">
                                                    <div className="cart-item-cat">{item.category}</div>
                                                    <div className="cart-item-name">{item.name}</div>
                                                    <div className="cart-item-price">{item.priceLabel}</div>

                                                    <div className="cart-item-controls">
                                                        <div className="cart-qty-stepper">
                                                            <button
                                                                type="button"
                                                                onClick={() => updateQuantity(item.id, item.quantity - 1)}
                                                                aria-label={`Decrease quantity of ${item.name}`}
                                                            >
                                                                <Minus size={13} />
                                                            </button>
                                                            <span>{item.quantity}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                                                aria-label={`Increase quantity of ${item.name}`}
                                                            >
                                                                <Plus size={13} />
                                                            </button>
                                                        </div>

                                                        <button
                                                            type="button"
                                                            className="cart-item-remove"
                                                            onClick={() => removeFromCart(item.id)}
                                                            aria-label={`Remove ${item.name}`}
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>

                            {/* Drawer Footer */}
                            {items.length > 0 && (
                                <div className="cart-drawer-footer">
                                    <div className="cart-delivery-note-wrap">
                                        <MapPin size={15} className="cart-note-icon" />
                                        <input
                                            type="text"
                                            placeholder="Delivery city / address (optional)"
                                            value={deliveryNote}
                                            onChange={(e) => setDeliveryNote(e.target.value)}
                                            className="cart-delivery-input"
                                        />
                                    </div>

                                    <div className="cart-subtotal-row">
                                        <span>
                                            {hasUnpricedItems ? 'Estimated Subtotal' : 'Subtotal'}
                                        </span>
                                        <strong>
                                            {subtotal > 0 ? formatNaira(subtotal) : 'Quote on WhatsApp'}
                                        </strong>
                                    </div>

                                    <a
                                        href={buildWhatsAppCheckoutUrl()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="cart-checkout-whatsapp-btn"
                                    >
                                        <MessageSquare size={18} />
                                        Order {totalItems} {totalItems === 1 ? 'Item' : 'Items'} via WhatsApp
                                    </a>
                                </div>
                            )}
                        </motion.aside>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
};
