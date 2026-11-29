import { useState, useEffect } from 'react';

const FALLBACK_DATA = {
    seo: {
        title: "Philux International - Premium Security, Energy & Infrastructure",
        description: "Philux International provides integrated security, solar energy, CCTV, and infrastructure solutions across Lagos, Abuja, Port Harcourt, Asaba and major cities in Nigeria.",
        keywords: "Security, Solar Energy, CCTV, Access Control, Lagos, Abuja, Port Harcourt, Asaba, Nigeria, Infrastructure, Vehicle Tracking",
        favicon: "/logo.png"
    },
    statistics: {
        installations: 500,
        clients: 350,
        locations: 12,
        yearsExperience: 14
    },
};

export const useWPData = (endpoint = '') => {
    const [data, setData] = useState(FALLBACK_DATA);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);

    useEffect(() => {
        // NEXT_PUBLIC_WP_API_URL is configured for GraphQL (/graphql), not REST endpoints like /statistics.
        // Static sections like statistics use local data directly without redundant network requests.
        const wpRestUrl = process.env.NEXT_PUBLIC_WP_REST_URL;
        if (!wpRestUrl || !endpoint || endpoint === 'statistics' || endpoint === 'globals') {
            setData(FALLBACK_DATA);
            setIsLoading(false);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        const fetchWPData = async () => {
            setIsLoading(true);
            try {
                const response = await fetch(`${wpRestUrl.replace(/\/$/, '')}/${endpoint}`, {
                    signal: controller.signal
                });
                if (!response.ok) throw new Error(`HTTP status ${response.status}`);

                const result = await response.json();
                if (isMounted) {
                    setData((prevData) => ({ ...prevData, ...result }));
                }
            } catch (err) {
                if (err.name !== 'AbortError') {
                    // Silently retain fallback data without crashing or triggering unhandled errors
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        fetchWPData();

        return () => {
            isMounted = false;
            controller.abort();
        };
    }, [endpoint]);

    return { data, isLoading, error };
};

