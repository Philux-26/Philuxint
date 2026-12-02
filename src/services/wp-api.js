/**
 * Advanced Headless WPGraphQL Engine
 * Interfacing Next.js SSG / Dynamic Client with WordPress & WooCommerce WPGraphQL
 */

const WP_API_URL = process.env.NEXT_PUBLIC_WP_API_URL || 'https://api.philuxint.com.ng/graphql';

// Production Headless Mode: Mock fallback data disabled
const MOCK_CATEGORIES = [];
const MOCK_POSTS = [];

// --- GRAPHQL FETCH HANDLER ---
// Server-side build cache & sequential queue to avoid overwhelming shared cPanel PHP workers
const ssrCache = new Map();
let ssrQueue = Promise.resolve();

async function executeGraphQLFetch(query, variables = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new Error('WPGraphQL request timed out')), timeoutMs);

    try {
        const res = await fetch(WP_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({ query, variables }),
            signal: controller.signal
        });

        if (!res.ok) {
            console.warn(`[WPGraphQL] HTTP status ${res.status} from ${WP_API_URL}`);
            return null;
        }

        const json = await res.json();
        if (json.errors) {
            console.warn("[WPGraphQL] Query returned errors:", json.errors);
            return null;
        }

        return json.data;
    } finally {
        clearTimeout(timeoutId);
    }
}

async function fetchGraphQL(query, variables = {}) {
    if (!WP_API_URL) return null;

    const isServer = typeof window === 'undefined';
    if (!isServer) {
        try {
            return await executeGraphQLFetch(query, variables, 15000);
        } catch (err) {
            console.warn("[WPGraphQL] Fetch failed:", err?.message || err);
            return null;
        }
    }

    const cacheKey = JSON.stringify({ query, variables });
    if (ssrCache.has(cacheKey)) {
        return ssrCache.get(cacheKey);
    }

    // Queue server-side requests sequentially with 1 retry so cPanel doesn't drop connections
    const task = ssrQueue.then(async () => {
        if (ssrCache.has(cacheKey)) {
            return ssrCache.get(cacheKey);
        }
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                const data = await executeGraphQLFetch(query, variables, 25000);
                if (data) {
                    ssrCache.set(cacheKey, data);
                    return data;
                }
            } catch (err) {
                console.warn(`[WPGraphQL] Build fetch attempt ${attempt} failed:`, err?.message || err);
            }
        }
        return null;
    });

    ssrQueue = task.catch(() => {});
    return task;
}

// Helper to decode HTML entities like &#8217;, &amp;, etc.
function decodeHtml(html = '') {
    return html
        .replace(/&#8217;/g, "’")
        .replace(/&#8216;/g, "‘")
        .replace(/&#8220;/g, "“")
        .replace(/&#8221;/g, "”")
        .replace(/&#038;/g, "&")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
}

// ==========================================
// BLOG POST QUERIES
// ==========================================

export const getCategories = async () => {
    if (!WP_API_URL) return [];
    try {
        const query = `
            query getCategoriesQuery {
                categories(first: 50) {
                    nodes {
                        databaseId
                        name
                        slug
                        count
                    }
                }
            }
        `;
        const data = await fetchGraphQL(query);
        if (data?.categories?.nodes?.length) {
            return data.categories.nodes
                .filter(c => c.slug?.toLowerCase() !== 'uncategorized')
                .map(c => ({
                    id: c.databaseId,
                    name: decodeHtml(c.name),
                    slug: c.slug,
                    count: c.count
                }));
        }
    } catch (err) {
        console.warn("getCategories error:", err.message);
    }

    return [];
};

export const getPosts = async (first = 6, after = null, categoryId = null) => {
    if (!WP_API_URL) {
        return { posts: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }

    try {
        const query = `
            query getPostsQuery($first: Int!, $after: String, $categoryIn: [ID]) {
                posts(first: $first, after: $after, where: { categoryIn: $categoryIn, status: PUBLISH }) {
                    pageInfo {
                        hasNextPage
                        endCursor
                    }
                    nodes {
                        databaseId
                        slug
                        title
                        excerpt
                        content
                        date
                        featuredImage {
                            node {
                                sourceUrl
                                altText
                            }
                        }
                        categories {
                            nodes {
                                databaseId
                                name
                                slug
                            }
                        }
                        tags {
                            nodes {
                                name
                            }
                        }
                    }
                }
            }
        `;

        const variables = { first, after, categoryIn: categoryId ? [categoryId] : null };
        const data = await fetchGraphQL(query, variables);

        if (data?.posts?.nodes?.length) {
            const posts = data.posts.nodes.map(post => {
                const cleanExcerpt = post.excerpt
                    ? decodeHtml(post.excerpt.replace(/(<([^>]+)>)/gi, "").trim())
                    : "";

                // Prioritize user-created categories over default 'Uncategorized'
                const allCats = post.categories?.nodes || [];
                const customCat = allCats.find(c => c.slug.toLowerCase() !== 'uncategorized');
                const selectedCat = customCat || allCats[0] || null;

                const categoryName = selectedCat
                    ? (selectedCat.slug.toLowerCase() === 'uncategorized' ? 'Security' : decodeHtml(selectedCat.name))
                    : "Security";

                return {
                    id: post.databaseId,
                    slug: post.slug,
                    title: decodeHtml(post.title || "Untitled Post"),
                    excerpt: cleanExcerpt,
                    content: post.content || "",
                    date: post.date ? new Date(post.date).toISOString().split('T')[0] : "Recent",
                    imageUrl: post.featuredImage?.node?.sourceUrl || "/images/cctv_surveillance.webp",
                    categoryId: selectedCat?.databaseId || null,
                    categoryName: categoryName,
                    tags: post.tags?.nodes?.map(t => decodeHtml(t.name)) || []
                };
            });

            return { posts, pageInfo: data.posts.pageInfo };
        }
    } catch (err) {
        console.warn("getPosts error:", err.message);
    }

    return { posts: [], pageInfo: { hasNextPage: false, endCursor: null } };
};

export const getAllPostIds = async () => {
    if (!WP_API_URL) return [];

    try {
        const query = `
            query getAllPostIds {
                posts(first: 100, where: { status: PUBLISH }) {
                    nodes {
                        databaseId
                        slug
                    }
                }
            }
        `;
        const data = await fetchGraphQL(query);
        if (data?.posts?.nodes?.length) {
            const paths = [];
            data.posts.nodes.forEach(p => {
                if (p.databaseId) paths.push(p.databaseId.toString());
                if (p.slug) paths.push(p.slug);
            });
            return Array.from(new Set(paths));
        }
    } catch (err) {
        console.warn("getAllPostIds error:", err.message);
    }

    return [];
};

export const getSinglePost = async (idOrSlug) => {
    if (!idOrSlug || !WP_API_URL) return null;

    const isNumeric = /^\d+$/.test(String(idOrSlug));

    try {
        const query = `
            query getPostById($id: ID!, $idType: PostIdType!) {
                post(id: $id, idType: $idType) {
                    databaseId
                    slug
                    title
                    content
                    excerpt
                    date
                    featuredImage {
                        node {
                            sourceUrl
                            altText
                        }
                    }
                    categories {
                        nodes {
                            databaseId
                            name
                            slug
                        }
                    }
                    tags {
                        nodes {
                            name
                        }
                    }
                    author {
                        node {
                            name
                        }
                    }
                }
            }
        `;

        const variables = {
            id: String(idOrSlug),
            idType: isNumeric ? 'DATABASE_ID' : 'SLUG'
        };

        const data = await fetchGraphQL(query, variables);
        const post = data?.post;

        if (post) {
            // Prioritize custom categories over 'Uncategorized'
            const allCats = post.categories?.nodes || [];
            const customCat = allCats.find(c => c.slug.toLowerCase() !== 'uncategorized');
            const selectedCat = customCat || allCats[0] || null;

            const categoryName = selectedCat
                ? (selectedCat.slug.toLowerCase() === 'uncategorized' ? 'Security' : decodeHtml(selectedCat.name))
                : "Security";

            return {
                id: post.databaseId,
                slug: post.slug,
                title: decodeHtml(post.title || "Untitled"),
                content: post.content || "<p>No content provided.</p>",
                excerpt: post.excerpt ? decodeHtml(post.excerpt.replace(/(<([^>]+)>)/gi, "").trim()) : "",
                date: post.date ? new Date(post.date).toISOString().split('T')[0] : "Recent",
                imageUrl: post.featuredImage?.node?.sourceUrl || "/images/cctv_surveillance.webp",
                categoryId: selectedCat?.databaseId || null,
                categoryName: categoryName,
                tags: post.tags?.nodes?.map(t => decodeHtml(t.name)) || [],
                author: post.author?.node?.name || "Philux Editorial Team"
            };
        }
    } catch (err) {
        console.warn("getSinglePost error:", err.message);
    }

    return null;
};

// ==========================================
// COMMENTS QUERIES & MUTATIONS (WPGraphQL)
// ==========================================

export const getComments = async (postId) => {
    if (!WP_API_URL || !postId) return [];

    try {
        const query = `
            query getComments($postId: ID!) {
                post(id: $postId, idType: DATABASE_ID) {
                    comments(first: 100, where: { order: ASC }) {
                        nodes {
                            databaseId
                            content
                            date
                            parentDatabaseId
                            author {
                                node {
                                    name
                                }
                            }
                        }
                    }
                }
            }
        `;

        const data = await fetchGraphQL(query, { postId: String(postId) });
        if (data?.post?.comments?.nodes) {
            return data.post.comments.nodes.map(c => ({
                id: c.databaseId,
                content: c.content,
                date: c.date ? new Date(c.date).toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' }) : '',
                parentId: c.parentDatabaseId || null,
                author_name: decodeHtml(c.author?.node?.name || "Anonymous Reader")
            }));
        }
    } catch (err) {
        console.warn("GraphQL comments fetch error:", err.message);
    }

    return [];
};

export const submitComment = async (postId, authorName, authorEmail, content, parentId = 0) => {
    if (!postId || !authorName || !content) {
        throw new Error("Please fill in your name, email, and comment.");
    }

    try {
        const mutation = `
            mutation submitCommentMutation($commentOn: Int!, $author: String!, $authorEmail: String!, $content: String!, $parent: ID) {
                createComment(input: {
                    commentOn: $commentOn,
                    author: $author,
                    authorEmail: $authorEmail,
                    content: $content,
                    parent: $parent
                }) {
                    success
                    comment {
                        databaseId
                        content
                        date
                        parentDatabaseId
                        author {
                            node {
                                name
                            }
                        }
                    }
                }
            }
        `;

        const variables = {
            commentOn: parseInt(postId, 10),
            author: authorName,
            authorEmail: authorEmail,
            content: content,
            parent: parentId ? String(parentId) : null
        };

        const data = await fetchGraphQL(mutation, variables);
        const created = data?.createComment?.comment;

        if (created) {
            return {
                id: created.databaseId,
                content: created.content,
                date: "Just now",
                parentId: created.parentDatabaseId || null,
                author_name: decodeHtml(created.author?.node?.name || authorName),
                isPending: false
            };
        }

        if (data?.createComment?.success) {
            return {
                id: Date.now(),
                content: `<p>${content}</p>`,
                date: "Just now",
                parentId: parentId || null,
                author_name: authorName,
                isPending: false
            };
        }
    } catch (gqlErr) {
        throw new Error(gqlErr.message || "Failed to submit comment to WordPress.");
    }

    throw new Error("Could not connect to WordPress comments API. Please check your network.");
};

// ==========================================
// WOOCOMMERCE PRODUCT QUERIES
// ==========================================
export const MOCK_PRODUCTS = [];


export const getProductCategories = async () => {
    if (!WP_API_URL) return [];
    try {
        const query = `
            query getProductCategoriesQuery {
                productCategories(first: 50, where: { hideEmpty: false }) {
                    nodes {
                        databaseId
                        name
                        slug
                    }
                }
            }
        `;
        const data = await fetchGraphQL(query);
        if (data?.productCategories?.nodes?.length) {
            return data.productCategories.nodes
                .filter(c => c.slug?.toLowerCase() !== 'uncategorized')
                .map(c => ({
                    id: c.databaseId,
                    name: decodeHtml(c.name),
                    slug: c.slug
                }));
        }
    } catch (e) {
        console.warn('WooCommerce getProductCategories error:', e.message);
    }

    return [];
};

const cleanPrice = (val) => {
    if (!val) return null;
    let s = String(val).trim();
    if (!s.includes('₦') && !isNaN(Number(s))) {
        s = `₦${Number(s).toLocaleString()}`;
    }
    return s;
};

const getNumericPrice = (str) => {
    if (!str) return 0;
    const num = parseFloat(String(str).replace(/[^0-9.]/g, ''));
    return isNaN(num) ? 0 : num;
};

const calcDiscountPercent = (regular, sale) => {
    const regNum = getNumericPrice(regular);
    const saleNum = getNumericPrice(sale);
    if (regNum > 0 && saleNum > 0 && regNum > saleNum) {
        const pct = Math.round(((regNum - saleNum) / regNum) * 100);
        return pct > 0 ? `${pct}%` : null;
    }
    return null;
};

const processProductPricing = (p) => {
    const regularPrice = cleanPrice(p.regularPrice);
    const salePrice = cleanPrice(p.salePrice);
    const fallbackPrice = cleanPrice(p.price);

    const now = Date.now();
    let isSaleActive = false;
    let saleEndDate = null;

    if (salePrice && regularPrice && salePrice !== regularPrice) {
        if (p.dateOnSaleTo) {
            const endTs = new Date(p.dateOnSaleTo).getTime();
            if (!isNaN(endTs)) {
                if (now <= endTs) {
                    isSaleActive = true;
                    saleEndDate = p.dateOnSaleTo;
                } else {
                    // Sale period has expired: only regular price should be displayed
                    isSaleActive = false;
                    saleEndDate = null;
                }
            } else {
                isSaleActive = true;
            }
        } else {
            // Ongoing sale without an expiry date
            isSaleActive = true;
        }
    }

    if (isSaleActive) {
        return {
            price: salePrice,
            regularPrice: regularPrice,
            salePrice: salePrice,
            onSale: true,
            saleEndDate: saleEndDate,
            discountPercent: calcDiscountPercent(regularPrice, salePrice)
        };
    } else {
        const display = regularPrice || fallbackPrice || "Contact for Price";
        return {
            price: display,
            regularPrice: null,
            salePrice: null,
            onSale: false,
            saleEndDate: null,
            discountPercent: null
        };
    }
};

const parseSpecifications = (description = '', shortDescription = '', catName = 'Security Equipment') => {
    const specs = [];
    const combined = `${shortDescription || ''} ${description || ''}`;

    // 1. Table rows: <tr><td>Label</td><td>Value</td></tr>
    const rowMatches = combined.matchAll(/<tr[^>]*>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi);
    for (const match of rowMatches) {
        const label = decodeHtml(match[1].replace(/<[^>]+>/g, '').trim());
        const value = decodeHtml(match[2].replace(/<[^>]+>/g, '').trim());
        if (label && value && !label.toLowerCase().includes('feature') && !label.toLowerCase().includes('specification')) {
            specs.push({ label, value });
        }
    }
    if (specs.length > 0) return specs;

    // 2. List items: <li>...</li>
    const listMatches = combined.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const match of listMatches) {
        const cleanItem = decodeHtml(match[1].replace(/<[^>]+>/g, '').trim());
        if (!cleanItem || cleanItem.toLowerCase().includes('http')) continue;

        const colonIdx = cleanItem.indexOf(':');
        if (colonIdx > 1 && colonIdx < 45) {
            const label = cleanItem.slice(0, colonIdx).trim();
            const value = cleanItem.slice(colonIdx + 1).trim();
            if (label && value) {
                specs.push({ label, value });
                continue;
            }
        }
        if (cleanItem.length > 2 && cleanItem.length < 150) {
            specs.push({ label: '', value: cleanItem });
        }
    }
    if (specs.length > 0) return specs;

    // 3. Paragraphs or break-separated lines: Label: Value
    const cleanText = decodeHtml(combined.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ''));
    const lines = cleanText.split('\n');
    for (const line of lines) {
        const trimmed = line.trim().replace(/^[•\-\*]\s*/, '');
        if (!trimmed || trimmed.toLowerCase().includes('http')) continue;

        const colonIdx = trimmed.indexOf(':');
        if (colonIdx > 1 && colonIdx < 45) {
            const label = trimmed.slice(0, colonIdx).trim();
            const value = trimmed.slice(colonIdx + 1).trim();
            if (label && value && label.length < 35 && value.length < 180) {
                specs.push({ label, value });
            }
        }
    }
    if (specs.length > 0) return specs;

    return [
        { label: 'Category', value: catName },
        { label: 'Condition', value: '100% Brand New & Factory Sealed' },
        { label: 'Authenticity', value: 'Genuine Certified Equipment' },
        { label: 'Warranty', value: 'Full Philux Warranty Included' },
        { label: 'Installation', value: 'Nationwide Professional Installation Available' }
    ];
};

export const getProducts = async (first = 24) => {
    if (!WP_API_URL) return { products: [] };
    try {
        const query = `
            query getProductsQuery {
                products(first: ${first}) {
                    nodes {
                        databaseId
                        name
                        slug
                        description
                        shortDescription
                        image { sourceUrl altText }
                        galleryImages {
                            nodes {
                                sourceUrl
                                altText
                            }
                        }
                        productCategories { nodes { databaseId name slug } }
                        ... on SimpleProduct {
                            price
                            regularPrice
                            salePrice
                            onSale
                            dateOnSaleFrom
                            dateOnSaleTo
                        }
                        ... on VariableProduct {
                            price
                            regularPrice
                            salePrice
                            onSale
                            dateOnSaleFrom
                            dateOnSaleTo
                        }
                    }
                }
            }
        `;

        const data = await fetchGraphQL(query);
        if (data?.products?.nodes?.length) {
            const liveProducts = data.products.nodes.map(p => {
                const mainImg = p.image?.sourceUrl || "/images/cctv_surveillance.webp";
                const otherImages = (p.galleryImages?.nodes || []).map(g => g.sourceUrl).filter(Boolean);
                const gallery = [mainImg, ...otherImages];

                // Filter out 'uncategorized'
                const customCat = (p.productCategories?.nodes || []).find(c => c.slug?.toLowerCase() !== 'uncategorized');
                const catName = customCat ? decodeHtml(customCat.name) : "Security Equipment";

                // Prices & Scheduled Sale calculation
                const pricing = processProductPricing(p);

                return {
                    id: p.databaseId,
                    name: decodeHtml(p.name),
                    slug: p.slug,
                    img: mainImg,
                    galleryImages: gallery.length > 0 ? gallery : [mainImg],
                    category: catName,
                    price: pricing.price,
                    regularPrice: pricing.regularPrice,
                    salePrice: pricing.salePrice,
                    onSale: pricing.onSale,
                    saleEndDate: pricing.saleEndDate,
                    discountPercent: pricing.discountPercent,
                    description: p.description || p.shortDescription || "",
                    shortDescription: p.shortDescription ? decodeHtml(p.shortDescription.replace(/(<([^>]+)>)/gi, "").trim()) : "",
                    specifications: parseSpecifications(p.description, p.shortDescription, catName),
                    inStock: true
                };
            });

            // Put live WooCommerce products at the front, followed by remaining demo models
            return { products: liveProducts };
        }
    } catch (e) {
        console.warn("WooCommerce GraphQL getProducts error:", e.message);
    }
    return { products: [] };
};

export const getSingleProduct = async (idOrSlug) => {
    if (!idOrSlug || !WP_API_URL) return null;
    const isNum = !isNaN(Number(idOrSlug));

    try {
        const query = `
            query getSingleProduct($id: ID!, $idType: ProductIdTypeEnum!) {
                product(id: $id, idType: $idType) {
                    databaseId
                    name
                    slug
                    description
                    shortDescription
                    image { sourceUrl altText }
                    galleryImages {
                        nodes {
                            sourceUrl
                            altText
                        }
                    }
                    productCategories { nodes { databaseId name slug } }
                    ... on SimpleProduct {
                        price
                        regularPrice
                        salePrice
                        onSale
                        dateOnSaleFrom
                        dateOnSaleTo
                    }
                    ... on VariableProduct {
                        price
                        regularPrice
                        salePrice
                        onSale
                        dateOnSaleFrom
                        dateOnSaleTo
                    }
                }
            }
        `;
        const variables = {
            id: String(idOrSlug),
            idType: isNum ? 'DATABASE_ID' : 'SLUG'
        };
        const data = await fetchGraphQL(query, variables);
        const p = data?.product;
        if (p) {
            const mainImg = p.image?.sourceUrl || "/images/cctv_surveillance.webp";
            const otherImages = (p.galleryImages?.nodes || []).map(g => g.sourceUrl).filter(Boolean);
            const gallery = [mainImg, ...otherImages];

            const customCat = (p.productCategories?.nodes || []).find(c => c.slug?.toLowerCase() !== 'uncategorized');
            const catName = customCat ? decodeHtml(customCat.name) : "Security Equipment";

            const pricing = processProductPricing(p);

            return {
                id: p.databaseId,
                name: decodeHtml(p.name),
                slug: p.slug,
                img: mainImg,
                galleryImages: gallery.length > 0 ? gallery : [mainImg],
                category: catName,
                price: pricing.price,
                regularPrice: pricing.regularPrice,
                salePrice: pricing.salePrice,
                onSale: pricing.onSale,
                saleEndDate: pricing.saleEndDate,
                discountPercent: pricing.discountPercent,
                description: p.description || p.shortDescription || "",
                shortDescription: p.shortDescription ? decodeHtml(p.shortDescription.replace(/(<([^>]+)>)/gi, "").trim()) : "",
                specifications: parseSpecifications(p.description, p.shortDescription, catName),
                inStock: true
            };
        }
    } catch (e) {
        console.warn("getSingleProduct error:", e.message);
    }
    return null;
};
