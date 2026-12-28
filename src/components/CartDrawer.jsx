import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    X,
    ShoppingBag,
    Plus,
    Minus,
    Trash2,
    MessageSquare,
    Lock,
    ArrowLeft,
    CheckCircle2,
    Truck,
    Store,
    Loader2,
    AlertCircle
} from 'lucide-react';
import { useCart, formatNaira } from '../context/CartContext';

const WHATSAPP_NUMBER = '2347060646045';
const PAYSTACK_PUBLIC_KEY = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || '';

const DELIVERY_OPTIONS = [
    { id: 'pickup', label: 'Office Pickup (Ikotun, Lagos)', fee: 0, eta: 'Same day' },
    { id: 'lagos', label: 'Lagos Doorstep Delivery', fee: 5000, eta: '24–48 hrs' },
    { id: 'interstate', label: 'Nationwide Waybill', fee: 12000, eta: '2–4 days' }
];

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

    const [view, setView] = useState('cart'); // 'cart' | 'checkout' | 'verifying' | 'success'
    const [customer, setCustomer] = useState({ name: '', email: '', phone: '' });
    const [deliveryMethod, setDeliveryMethod] = useState('lagos');
    const [deliveryState, setDeliveryState] = useState('Lagos');
    const [deliveryAddress, setDeliveryAddress] = useState('');
    const [needsInstallation, setNeedsInstallation] = useState(false);
    const [checkoutError, setCheckoutError] = useState('');
    const [orderReceipt, setOrderReceipt] = useState(null);

    const selectedDelivery = DELIVERY_OPTIONS.find((d) => d.id === deliveryMethod) || DELIVERY_OPTIONS[0];
    const totalPayable = subtotal + selectedDelivery.fee;

    useEffect(() => {
        const handleKey = (e) => {
            if (e.key === 'Escape' && isCartOpen && view !== 'verifying') {
                setIsCartOpen(false);
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [isCartOpen, setIsCartOpen, view]);

    // Reset to cart view when drawer closes after success
    const handleClose = () => {
        if (view === 'verifying') return;
        setIsCartOpen(false);
        if (view === 'success') {
            setTimeout(() => {
                setView('cart');
                setOrderReceipt(null);
            }, 300);
        }
    };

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

        const message = `Hello Philux International, I would like to place an order from the Philux Shop:\n\n${lines.join('\n')}\n\n${totalLine}\n\nPlease confirm availability and send invoice/payment details.`;
        return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    };

    const verifyOrderOnServer = async (reference) => {
        setView('verifying');
        setCheckoutError('');

        try {
            const res = await fetch('/api/verify-order.php', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify({
                    reference,
                    customer,
                    delivery: {
                        method: deliveryMethod,
                        state: deliveryMethod === 'pickup' ? 'Lagos' : deliveryState,
                        address: deliveryAddress,
                        installation: needsInstallation
                    },
                    items: items.map((item) => ({
                        id: item.id,
                        name: item.name,
                        quantity: item.quantity,
                        unitPrice: item.unitPrice
                    }))
                })
            });

            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                throw new Error(data?.error || 'Could not verify payment on server.');
            }

            setOrderReceipt(data);
            clearCart();
            setView('success');
        } catch (err) {
            setCheckoutError(
                `${err.message} Your payment reference is ${reference}. Please contact Philux support on WhatsApp with this reference.`
            );
            setView('checkout');
        }
    };

    const handlePayNow = (e) => {
        e.preventDefault();
        setCheckoutError('');

        if (!customer.name.trim() || !customer.email.trim() || !customer.phone.trim()) {
            setCheckoutError('Please fill in your full name, email, and phone number.');
            return;
        }

        if (deliveryMethod !== 'pickup' && !deliveryAddress.trim()) {
            setCheckoutError('Please enter your delivery address.');
            return;
        }

        if (!PAYSTACK_PUBLIC_KEY) {
            setCheckoutError('Online card payment is being activated. Please use "Order via WhatsApp" below or add NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY.');
            return;
        }

        if (typeof window === 'undefined' || !window.PaystackPop) {
            setCheckoutError('Payment gateway is still loading. Please try again in a moment.');
            return;
        }

        const txRef = `PHX-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

        const handler = window.PaystackPop.setup({
            key: PAYSTACK_PUBLIC_KEY,
            email: customer.email.trim(),
            amount: Math.round(totalPayable * 100), // Paystack expects kobo
            currency: 'NGN',
            ref: txRef,
            metadata: {
                custom_fields: [
                    { display_name: 'Customer Name', variable_name: 'customer_name', value: customer.name.trim() },
                    { display_name: 'Phone Number', variable_name: 'phone', value: customer.phone.trim() },
                    { display_name: 'Delivery Method', variable_name: 'delivery_method', value: selectedDelivery.label }
                ]
            },
            callback: function (response) {
                verifyOrderOnServer(response.reference);
            },
            onClose: function () {
                setCheckoutError('Payment window was closed before completion.');
            }
        });

        handler.openIframe();
    };

    const buildReceiptWhatsAppUrl = () => {
        if (!orderReceipt) return '#';
        const msg = `Hello Philux International, I just completed an online payment!\n\nOrder ID: ${orderReceipt.orderId}\nPaystack Ref: ${orderReceipt.reference}\nAmount Paid: ${formatNaira(orderReceipt.amountPaid)}\nName: ${customer.name}\nPhone: ${customer.phone}\n\nPlease confirm dispatch.`;
        return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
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
                                setView('cart');
                                setIsCartOpen(true);
                            }}
                        >
                            View Cart ({totalItems})
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Slide-Over Cart & Checkout Drawer */}
            <AnimatePresence>
                {isCartOpen && (
                    <motion.div
                        className="cart-drawer-backdrop"
                        data-lenis-prevent="true"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={handleClose}
                    >
                        <motion.aside
                            className="cart-drawer-panel"
                            data-lenis-prevent="true"
                            initial={{ x: '100%' }}
                            animate={{ x: 0 }}
                            exit={{ x: '100%' }}
                            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
                            onClick={(e) => e.stopPropagation()}
                            aria-label="Shopping Cart and Checkout"
                        >
                            {/* Drawer Header */}
                            <div className="cart-drawer-header">
                                <div className="cart-drawer-title-wrap">
                                    {view === 'checkout' ? (
                                        <button
                                            type="button"
                                            className="cart-back-btn"
                                            onClick={() => {
                                                setCheckoutError('');
                                                setView('cart');
                                            }}
                                            aria-label="Back to cart"
                                        >
                                            <ArrowLeft size={18} />
                                        </button>
                                    ) : (
                                        <ShoppingBag size={20} className="text-red" />
                                    )}
                                    <h3>
                                        {view === 'cart' && `Your Cart (${totalItems})`}
                                        {view === 'checkout' && 'Secure Checkout'}
                                        {view === 'verifying' && 'Verifying Payment'}
                                        {view === 'success' && 'Order Confirmed'}
                                    </h3>
                                </div>
                                <div className="cart-drawer-header-actions">
                                    {view === 'cart' && items.length > 0 && (
                                        <button
                                            type="button"
                                            className="cart-clear-btn"
                                            onClick={clearCart}
                                        >
                                            Clear
                                        </button>
                                    )}
                                    {view !== 'verifying' && (
                                        <button
                                            type="button"
                                            className="cart-close-btn"
                                            onClick={handleClose}
                                            aria-label="Close cart"
                                        >
                                            <X size={20} />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* VIEW 1: CART ITEMS */}
                            {view === 'cart' && (
                                <>
                                    <div className="cart-drawer-body" data-lenis-prevent="true">
                                        {items.length === 0 ? (
                                            <div className="cart-empty-state">
                                                <div className="cart-empty-icon">
                                                    <ShoppingBag size={36} />
                                                </div>
                                                <h4>Your Philux Cart is empty</h4>
                                                <p>
                                                    Tap <strong>Add to Cart</strong> on any CCTV camera, tracker, solar inverter, or security kit to place your order.
                                                </p>
                                                <button
                                                    type="button"
                                                    className="cart-continue-btn"
                                                    onClick={handleClose}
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

                                    {items.length > 0 && (
                                        <div className="cart-drawer-footer">
                                            <div className="cart-subtotal-row">
                                                <span>{hasUnpricedItems ? 'Estimated Subtotal' : 'Subtotal'}</span>
                                                <strong>{subtotal > 0 ? formatNaira(subtotal) : 'Quote Needed'}</strong>
                                            </div>

                                            {hasUnpricedItems && (
                                                <div className="cart-unpriced-notice">
                                                    <AlertCircle size={15} />
                                                    <span>Some items require a custom quote. Use WhatsApp below or remove them to pay online.</span>
                                                </div>
                                            )}

                                            {!hasUnpricedItems && subtotal > 0 && (
                                                <button
                                                    type="button"
                                                    className="cart-proceed-checkout-btn"
                                                    onClick={() => {
                                                        setCheckoutError('');
                                                        setView('checkout');
                                                    }}
                                                >
                                                    <Lock size={16} />
                                                    Proceed to Checkout ({formatNaira(subtotal)})
                                                </button>
                                            )}

                                            <a
                                                href={buildWhatsAppCheckoutUrl()}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="cart-checkout-whatsapp-btn"
                                            >
                                                <MessageSquare size={17} />
                                                Order via WhatsApp
                                            </a>
                                        </div>
                                    )}
                                </>
                            )}

                            {/* VIEW 2: CHECKOUT FORM */}
                            {view === 'checkout' && (
                                <form className="cart-checkout-form" onSubmit={handlePayNow}>
                                    <div className="cart-drawer-body" data-lenis-prevent="true">
                                        {checkoutError && (
                                            <div className="checkout-error-banner">
                                                <AlertCircle size={16} />
                                                <span>{checkoutError}</span>
                                            </div>
                                        )}

                                        <div className="checkout-section-title">1. Contact Details</div>
                                        <div className="checkout-field-group">
                                            <input
                                                type="text"
                                                required
                                                placeholder="Full Name *"
                                                value={customer.name}
                                                onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                                                className="checkout-input"
                                            />
                                            <input
                                                type="email"
                                                required
                                                placeholder="Email Address (for receipt) *"
                                                value={customer.email}
                                                onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                                                className="checkout-input"
                                            />
                                            <input
                                                type="tel"
                                                required
                                                placeholder="Phone / WhatsApp Number *"
                                                value={customer.phone}
                                                onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                                                className="checkout-input"
                                            />
                                        </div>

                                        <div className="checkout-section-title">2. Delivery Method</div>
                                        <div className="checkout-delivery-list">
                                            {DELIVERY_OPTIONS.map((opt) => (
                                                <label
                                                    key={opt.id}
                                                    className={`checkout-delivery-card ${deliveryMethod === opt.id ? 'active' : ''}`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="deliveryMethod"
                                                        value={opt.id}
                                                        checked={deliveryMethod === opt.id}
                                                        onChange={() => setDeliveryMethod(opt.id)}
                                                    />
                                                    <div className="checkout-delivery-icon">
                                                        {opt.id === 'pickup' ? <Store size={16} /> : <Truck size={16} />}
                                                    </div>
                                                    <div className="checkout-delivery-meta">
                                                        <strong>{opt.label}</strong>
                                                        <span>{opt.eta}</span>
                                                    </div>
                                                    <div className="checkout-delivery-fee">
                                                        {opt.fee === 0 ? 'Free' : formatNaira(opt.fee)}
                                                    </div>
                                                </label>
                                            ))}
                                        </div>

                                        {deliveryMethod !== 'pickup' && (
                                            <div className="checkout-field-group" style={{ marginTop: '12px' }}>
                                                <input
                                                    type="text"
                                                    required
                                                    placeholder="State (e.g. Lagos, Abuja, Rivers) *"
                                                    value={deliveryState}
                                                    onChange={(e) => setDeliveryState(e.target.value)}
                                                    className="checkout-input"
                                                />
                                                <input
                                                    type="text"
                                                    required
                                                    placeholder="Full Street Delivery Address *"
                                                    value={deliveryAddress}
                                                    onChange={(e) => setDeliveryAddress(e.target.value)}
                                                    className="checkout-input"
                                                />
                                            </div>
                                        )}

                                        <label className="checkout-install-checkbox">
                                            <input
                                                type="checkbox"
                                                checked={needsInstallation}
                                                onChange={(e) => setNeedsInstallation(e.target.checked)}
                                            />
                                            <span>Request professional Philux installation (engineer will contact you)</span>
                                        </label>

                                        <div className="checkout-summary-box">
                                            <div className="checkout-summary-line">
                                                <span>Equipment ({totalItems} {totalItems === 1 ? 'item' : 'items'})</span>
                                                <span>{formatNaira(subtotal)}</span>
                                            </div>
                                            <div className="checkout-summary-line">
                                                <span>Delivery Fee</span>
                                                <span>{selectedDelivery.fee === 0 ? 'Free' : formatNaira(selectedDelivery.fee)}</span>
                                            </div>
                                            <div className="checkout-summary-total">
                                                <span>Total Payable</span>
                                                <strong>{formatNaira(totalPayable)}</strong>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="cart-drawer-footer">
                                        <button type="submit" className="cart-proceed-checkout-btn">
                                            <Lock size={16} />
                                            Pay {formatNaira(totalPayable)} Securely
                                        </button>
                                        <div className="checkout-trust-note">
                                            Secured by Paystack &bull; Cards, Bank Transfer &amp; USSD
                                        </div>
                                    </div>
                                </form>
                            )}

                            {/* VIEW 3: VERIFYING PAYMENT */}
                            {view === 'verifying' && (
                                <div className="cart-drawer-body cart-verifying-state">
                                    <Loader2 size={44} className="spinner text-red" />
                                    <h4>Confirming Your Payment...</h4>
                                    <p>Please wait while we verify your transaction and register your order.</p>
                                </div>
                            )}

                            {/* VIEW 4: ORDER CONFIRMED RECEIPT */}
                            {view === 'success' && orderReceipt && (
                                <div className="cart-drawer-body cart-success-state">
                                    <div className="cart-success-icon">
                                        <CheckCircle2 size={44} />
                                    </div>
                                    <h4>Payment Verified!</h4>
                                    <p className="cart-success-sub">
                                        Thank you, <strong>{customer.name}</strong>. Your order has been received and our dispatch team has been notified.
                                    </p>

                                    <div className="cart-receipt-card">
                                        <div>
                                            <span>Order ID</span>
                                            <strong>#{orderReceipt.orderId}</strong>
                                        </div>
                                        <div>
                                            <span>Payment Ref</span>
                                            <strong>{orderReceipt.reference}</strong>
                                        </div>
                                        <div>
                                            <span>Amount Paid</span>
                                            <strong>{formatNaira(orderReceipt.amountPaid)}</strong>
                                        </div>
                                    </div>

                                    <a
                                        href={buildReceiptWhatsAppUrl()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="cart-checkout-whatsapp-btn"
                                        style={{ marginBottom: '10px' }}
                                    >
                                        <MessageSquare size={17} />
                                        Send Receipt to Dispatch on WhatsApp
                                    </a>

                                    <button
                                        type="button"
                                        className="cart-continue-btn"
                                        style={{ width: '100%' }}
                                        onClick={handleClose}
                                    >
                                        Continue Shopping
                                    </button>
                                </div>
                            )}
                        </motion.aside>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
};
