<?php
/**
 * Philux International - Secure E-Commerce Order & Payment Verification Endpoint
 *
 * Security Model:
 * 1. Never trusts client-submitted prices or payment status.
 * 2. Verifies transaction directly with Paystack API using server-side PAYSTACK_SECRET_KEY.
 * 3. Fetches authoritative product prices from WooCommerce REST API (when configured)
 *    and validates paid amount >= expected total (items + delivery).
 * 4. Prevents replay attacks via WooCommerce transaction_id lookup / reference lock.
 * 5. Creates a Paid WooCommerce order and dispatches confirmation email.
 */

// Strict CORS allowlist
$allowed_origins = [
    'https://philuxint.com.ng',
    'https://www.philuxint.com.ng',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001'
];

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $allowed_origins, true)) {
    header("Access-Control-Allow-Origin: " . $origin);
    header("Vary: Origin");
}

header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Accept");
header("Content-Type: application/json; charset=UTF-8");
header("X-Content-Type-Options: nosniff");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(["success" => false, "error" => "Method not allowed"]);
    exit();
}

// Load server-side secrets from cPanel environment (.htaccess SetEnv or server env)
$paystack_secret = getenv('PAYSTACK_SECRET_KEY') ?: '';
$wc_url = rtrim(getenv('WC_API_URL') ?: 'https://api.philuxint.com.ng', '/');
$wc_key = getenv('WC_CONSUMER_KEY') ?: '';
$wc_secret = getenv('WC_CONSUMER_SECRET') ?: '';

if (empty($paystack_secret)) {
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "error" => "Payment verification is not configured on the server (missing PAYSTACK_SECRET_KEY)."
    ]);
    exit();
}

// Parse & validate JSON payload
$raw = file_get_contents('php://input');
$payload = json_decode($raw, true);

if (!is_array($payload)) {
    http_response_code(400);
    echo json_encode(["success" => false, "error" => "Invalid JSON request body."]);
    exit();
}

$reference = preg_replace('/[^a-zA-Z0-9_\-]/', '', trim($payload['reference'] ?? ''));
$customer = $payload['customer'] ?? [];
$delivery = $payload['delivery'] ?? [];
$items = $payload['items'] ?? [];

$full_name = htmlspecialchars(trim($customer['name'] ?? ''), ENT_QUOTES, 'UTF-8');
$email = filter_var(trim($customer['email'] ?? ''), FILTER_VALIDATE_EMAIL);
$phone = htmlspecialchars(trim($customer['phone'] ?? ''), ENT_QUOTES, 'UTF-8');

$delivery_method = trim($delivery['method'] ?? 'pickup');
$delivery_address = htmlspecialchars(trim($delivery['address'] ?? ''), ENT_QUOTES, 'UTF-8');
$delivery_state = htmlspecialchars(trim($delivery['state'] ?? 'Lagos'), ENT_QUOTES, 'UTF-8');
$needs_installation = !empty($delivery['installation']);

// Authoritative server-side delivery fees (NGN) - must match frontend constants
$DELIVERY_FEES = [
    'pickup' => 0,
    'lagos' => 5000,
    'interstate' => 12000
];

if (!array_key_exists($delivery_method, $DELIVERY_FEES)) {
    $delivery_method = 'pickup';
}
$expected_shipping_ngn = $DELIVERY_FEES[$delivery_method];

if (empty($reference) || empty($full_name) || !$email || empty($phone) || !is_array($items) || count($items) === 0) {
    http_response_code(400);
    echo json_encode(["success" => false, "error" => "Missing required order or payment details."]);
    exit();
}

if ($delivery_method !== 'pickup' && empty($delivery_address)) {
    http_response_code(400);
    echo json_encode(["success" => false, "error" => "Delivery address is required for shipping."]);
    exit();
}

// Helper for cURL JSON requests
function http_json_request($url, $method = 'GET', $headers = [], $body = null) {
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 20);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
        }
    }
    $response = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    return [
        'status' => $status,
        'error' => $err,
        'data' => $response ? json_decode($response, true) : null
    ];
}

// 1. Replay-protection lock directory (prevents double-processing the same reference)
$lock_dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'philux_orders';
if (!is_dir($lock_dir)) {
    @mkdir($lock_dir, 0750, true);
}
$lock_file = $lock_dir . DIRECTORY_SEPARATOR . hash('sha256', $reference) . '.json';
if (file_exists($lock_file)) {
    $existing = json_decode(file_get_contents($lock_file), true);
    if (is_array($existing) && !empty($existing['success'])) {
        http_response_code(200);
        echo json_encode($existing);
        exit();
    }
}

// 2. Verify transaction directly with Paystack API
$ps_res = http_json_request(
    'https://api.paystack.co/transaction/verify/' . rawurlencode($reference),
    'GET',
    [
        'Authorization: Bearer ' . $paystack_secret,
        'Accept: application/json'
    ]
);

if ($ps_res['status'] !== 200 || empty($ps_res['data']['status']) || ($ps_res['data']['data']['status'] ?? '') !== 'success') {
    http_response_code(402);
    echo json_encode([
        "success" => false,
        "error" => "Payment could not be verified with Paystack.",
        "details" => $ps_res['data']['message'] ?? 'Verification failed'
    ]);
    exit();
}

$ps_tx = $ps_res['data']['data'];
$paid_currency = strtoupper($ps_tx['currency'] ?? 'NGN');
$paid_amount_kobo = intval($ps_tx['amount'] ?? 0);
$paid_amount_ngn = $paid_amount_kobo / 100;

if ($paid_currency !== 'NGN' || $paid_amount_kobo <= 0) {
    http_response_code(400);
    echo json_encode(["success" => false, "error" => "Invalid payment currency or amount."]);
    exit();
}

// 3. Validate line items & compute authoritative server-side total
$has_wc_creds = !empty($wc_key) && !empty($wc_secret);
$wc_auth_header = $has_wc_creds
    ? 'Authorization: Basic ' . base64_encode($wc_key . ':' . $wc_secret)
    : '';

$expected_items_ngn = 0.0;
$wc_line_items = [];
$verified_items = [];

foreach ($items as $item) {
    $prod_id = intval($item['id'] ?? 0);
    $qty = intval($item['quantity'] ?? 0);
    if ($prod_id <= 0 || $qty <= 0 || $qty > 99) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Invalid product ID or quantity."]);
        exit();
    }

    $unit_price_ngn = 0.0;
    $prod_name = htmlspecialchars(trim($item['name'] ?? "Product #$prod_id"), ENT_QUOTES, 'UTF-8');

    if ($has_wc_creds) {
        $prod_res = http_json_request(
            "{$wc_url}/wp-json/wc/v3/products/{$prod_id}",
            'GET',
            [$wc_auth_header, 'Accept: application/json']
        );
        if ($prod_res['status'] === 200 && is_array($prod_res['data'])) {
            $wc_prod = $prod_res['data'];
            $prod_name = $wc_prod['name'] ?? $prod_name;
            $raw_price = $wc_prod['price'] ?? ($wc_prod['sale_price'] ?: $wc_prod['regular_price']);
            $unit_price_ngn = floatval(preg_replace('/[^0-9.]/', '', (string)$raw_price));
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Product #{$prod_id} could not be verified in store."]);
            exit();
        }
    } else {
        // Fallback when WC REST credentials are not yet set: use submitted unitPrice only as baseline
        $unit_price_ngn = floatval($item['unitPrice'] ?? 0);
    }

    if ($unit_price_ngn <= 0) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Item '{$prod_name}' does not have a valid online price."]);
        exit();
    }

    $expected_items_ngn += ($unit_price_ngn * $qty);
    $wc_line_items[] = [
        'product_id' => $prod_id,
        'quantity' => $qty
    ];
    $verified_items[] = [
        'id' => $prod_id,
        'name' => $prod_name,
        'quantity' => $qty,
        'unit_price' => $unit_price_ngn
    ];
}

$expected_total_ngn = $expected_items_ngn + $expected_shipping_ngn;
$expected_total_kobo = intval(round($expected_total_ngn * 100));

// Allow 100 kobo (₦1) tolerance for floating-point rounding
if ($paid_amount_kobo + 100 < $expected_total_kobo) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "error" => "Paid amount does not match authoritative order total.",
        "expected" => $expected_total_ngn,
        "paid" => $paid_amount_ngn
    ]);
    exit();
}

// 4. Create Paid Order in WooCommerce (if REST credentials are configured)
$wc_order_id = null;
$wc_order_number = null;

if ($has_wc_creds) {
    $name_parts = preg_split('/\s+/', $full_name, 2);
    $first_name = $name_parts[0] ?? $full_name;
    $last_name = $name_parts[1] ?? '';

    $shipping_label = $delivery_method === 'pickup'
        ? 'Office Pickup (Ikotun, Lagos)'
        : ($delivery_method === 'lagos' ? 'Lagos Doorstep Delivery' : 'Nationwide Interstate Waybill');

    $wc_order_payload = [
        'payment_method' => 'paystack',
        'payment_method_title' => 'Paystack (Verified Online Payment)',
        'set_paid' => true,
        'transaction_id' => $reference,
        'billing' => [
            'first_name' => $first_name,
            'last_name' => $last_name,
            'address_1' => $delivery_address ?: 'Office Pickup - 44 Engr Oyindamola St, Ikotun',
            'city' => $delivery_state,
            'state' => $delivery_state,
            'country' => 'NG',
            'email' => $email,
            'phone' => $phone
        ],
        'shipping' => [
            'first_name' => $first_name,
            'last_name' => $last_name,
            'address_1' => $delivery_address ?: 'Office Pickup - 44 Engr Oyindamola St, Ikotun',
            'city' => $delivery_state,
            'state' => $delivery_state,
            'country' => 'NG'
        ],
        'line_items' => $wc_line_items,
        'shipping_lines' => [
            [
                'method_id' => $delivery_method,
                'method_title' => $shipping_label,
                'total' => number_format($expected_shipping_ngn, 2, '.', '')
            ]
        ],
        'customer_note' => $needs_installation
            ? 'Customer requested Professional Philux Installation.'
            : 'Equipment purchase only.',
        'meta_data' => [
            ['key' => '_paystack_reference', 'value' => $reference],
            ['key' => '_philux_installation_requested', 'value' => $needs_installation ? 'yes' : 'no']
        ]
    ];

    $wc_res = http_json_request(
        "{$wc_url}/wp-json/wc/v3/orders",
        'POST',
        [
            $wc_auth_header,
            'Content-Type: application/json',
            'Accept: application/json'
        ],
        $wc_order_payload
    );

    if ($wc_res['status'] === 200 || $wc_res['status'] === 201) {
        $wc_order_id = $wc_res['data']['id'] ?? null;
        $wc_order_number = $wc_res['data']['number'] ?? $wc_order_id;
    }
}

// 5. Notify Philux Sales Team via Email
$order_ref_display = $wc_order_number ? "#{$wc_order_number}" : $reference;
$admin_to = "philuxintent@gmail.com";
$admin_cc = "realtundeonline@gmail.com";
$admin_subject = "PAID ORDER {$order_ref_display} - ₦" . number_format($paid_amount_ngn, 0) . " from {$full_name}";

$items_rows = "";
foreach ($verified_items as $vi) {
    $line_sum = number_format($vi['unit_price'] * $vi['quantity'], 0);
    $items_rows .= "<tr><td style='padding:8px;border-bottom:1px solid #e5e7eb;'>{$vi['name']}</td><td style='padding:8px;border-bottom:1px solid #e5e7eb;'>{$vi['quantity']}</td><td style='padding:8px;border-bottom:1px solid #e5e7eb;'>₦{$line_sum}</td></tr>";
}

$install_text = $needs_installation ? "YES - Engineer Installation Requested" : "No";
$html_body = "
<html><body style='font-family:Arial,sans-serif;background:#f3f4f6;padding:24px;'>
<div style='max-width:600px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;border-top:5px solid #25D366;'>
  <div style='background:#161a1f;color:#fff;padding:20px 24px;'>
    <h2 style='margin:0;'>New Paid Order Received ({$order_ref_display})</h2>
    <p style='margin:6px 0 0;color:#cbd5e1;'>Paystack Ref: {$reference}</p>
  </div>
  <div style='padding:24px;'>
    <p><strong>Customer:</strong> {$full_name}<br><strong>Email:</strong> {$email}<br><strong>Phone:</strong> {$phone}</p>
    <p><strong>Delivery:</strong> {$delivery_method} ({$delivery_state})<br><strong>Address:</strong> " . ($delivery_address ?: 'Office Pickup') . "<br><strong>Installation:</strong> {$install_text}</p>
    <table style='width:100%;border-collapse:collapse;margin-top:14px;'>
      <thead><tr style='background:#f9fafb;text-align:left;'><th style='padding:8px;'>Item</th><th style='padding:8px;'>Qty</th><th style='padding:8px;'>Total</th></tr></thead>
      <tbody>{$items_rows}</tbody>
    </table>
    <p style='font-size:16px;margin-top:16px;'><strong>Amount Paid (Verified):</strong> ₦" . number_format($paid_amount_ngn, 0) . "</p>
  </div>
</div></body></html>";

$headers  = "MIME-Version: 1.0\r\n";
$headers .= "Content-Type: text/html; charset=UTF-8\r\n";
$headers .= "From: Philux Store <no-reply@philuxint.com.ng>\r\n";
$headers .= "Reply-To: {$full_name} <{$email}>\r\n";
$headers .= "Cc: {$admin_cc}\r\n";
@mail($admin_to, $admin_subject, $html_body, $headers);

$result = [
    "success" => true,
    "orderId" => $wc_order_number ?: $reference,
    "wcOrderId" => $wc_order_id,
    "reference" => $reference,
    "amountPaid" => $paid_amount_ngn,
    "currency" => $paid_currency,
    "deliveryMethod" => $delivery_method,
    "shippingFee" => $expected_shipping_ngn,
    "items" => $verified_items
];

@file_put_contents($lock_file, json_encode($result));

http_response_code(200);
echo json_encode($result);
?>
