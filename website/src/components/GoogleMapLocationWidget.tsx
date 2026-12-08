import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';

export interface ResolvedGpsLocation {
  latitude: number;
  longitude: number;
  formattedAddress: string;
  city?: string;
  state?: string;
  pincode?: string;
  mapsQuery: string;
}

export function buildGoogleMapsSearchUrl(query: string): string {
  const clean = query.trim() || 'Todabhim, Karauli, Rajasthan 321611';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`;
}

export function buildGoogleMapsDirectionsUrl(destination: string): string {
  const clean = destination.trim() || 'Todabhim, Karauli, Rajasthan 321611';
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(clean)}`;
}

export function buildGoogleMapsEmbedUrl(query: string, zoom = 14): string {
  const clean = query.trim() || 'Todabhim, Karauli, Rajasthan 321611';
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (apiKey) {
    return `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(
      apiKey
    )}&q=${encodeURIComponent(clean)}&zoom=${zoom}`;
  }
  return `https://www.google.com/maps?q=${encodeURIComponent(clean)}&z=${zoom}&output=embed`;
}

interface GoogleMapEmbedCardProps {
  query: string;
  titleHi?: string;
  titleEn?: string;
  subtitleHi?: string;
  subtitleEn?: string;
  height?: number;
  zoom?: number;
  collapsible?: boolean;
  defaultExpanded?: boolean;
}

export const GoogleMapEmbedCard: React.FC<GoogleMapEmbedCardProps> = ({
  query,
  titleHi,
  titleEn,
  subtitleHi,
  subtitleEn,
  height = 240,
  zoom = 14,
  collapsible = false,
  defaultExpanded = true,
}) => {
  const { t } = useLanguage();
  const [isExpanded, setIsExpanded] = useState(collapsible ? defaultExpanded : true);

  const effectiveQuery = query.trim() || 'Todabhim, District Karauli, Rajasthan 321611';
  const searchUrl = buildGoogleMapsSearchUrl(effectiveQuery);
  const directionsUrl = buildGoogleMapsDirectionsUrl(effectiveQuery);
  const embedUrl = buildGoogleMapsEmbedUrl(effectiveQuery, zoom);

  return (
    <div
      style={{
        border: '1px solid var(--nitya-border)',
        borderRadius: 'var(--radius-sm)',
        backgroundColor: '#ffffff',
        padding: '0.85rem 1rem',
        marginTop: '0.75rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.6rem',
        }}
      >
        <div>
          <div
            style={{
              fontWeight: 700,
              fontSize: '0.92rem',
              color: 'var(--nitya-deep-emerald)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
            }}
          >
            <span aria-hidden="true">📍</span>
            <span>
              {titleHi && titleEn
                ? t(titleHi, titleEn)
                : t('Google Maps लोकेशन एवं नेविगेशन', 'Google Maps Location & Navigation')}
            </span>
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)', marginTop: '0.15rem' }}>
            {subtitleHi && subtitleEn ? t(subtitleHi, subtitleEn) : effectiveQuery}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {collapsible && (
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: '0.35rem 0.7rem', minHeight: 36, fontSize: '0.8rem' }}
              onClick={() => setIsExpanded((prev) => !prev)}
            >
              {isExpanded
                ? t('मैप छुपाएं ▲', 'Hide Map ▲')
                : t('मैप प्रिव्यू देखें ▼', 'Show Map Preview ▼')}
            </button>
          )}

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
            style={{
              padding: '0.35rem 0.75rem',
              minHeight: 36,
              fontSize: '0.8rem',
              textDecoration: 'none',
            }}
          >
            {t('रास्ता देखें (Directions) ↗', 'Get Directions ↗')}
          </a>

          <a
            href={searchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline"
            style={{
              padding: '0.35rem 0.75rem',
              minHeight: 36,
              fontSize: '0.8rem',
              textDecoration: 'none',
            }}
          >
            {t('Google Maps में खोलें ↗', 'Open in Google Maps ↗')}
          </a>
        </div>
      </div>

      {isExpanded && (
        <div
          style={{
            marginTop: '0.75rem',
            borderRadius: 'var(--radius-sm)',
            overflow: 'hidden',
            border: '1px solid var(--nitya-border)',
            backgroundColor: 'var(--nitya-soft-sage)',
          }}
        >
          <iframe
            title={`Google Map - ${effectiveQuery}`}
            src={embedUrl}
            width="100%"
            height={height}
            style={{ border: 0, display: 'block' }}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
          />
        </div>
      )}
    </div>
  );
};

interface GpsLocationDetectorButtonProps {
  onLocationResolved: (location: ResolvedGpsLocation) => void;
  buttonLabelHi?: string;
  buttonLabelEn?: string;
}

export const GpsLocationDetectorButton: React.FC<GpsLocationDetectorButtonProps> = ({
  onLocationResolved,
  buttonLabelHi,
  buttonLabelEn,
}) => {
  const { t } = useLanguage();
  const [isDetecting, setIsDetecting] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const handleDetectGps = () => {
    setGpsNotice(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice({
        type: 'error',
        text: t(
          'आपके ब्राउज़र में GPS लोकेशन समर्थित नहीं है। कृपया पता मैन्युअल रूप से लिखें।',
          'Browser GPS Geolocation is not supported on this device. Please type your address manually.'
        ),
      });
      return;
    }

    setIsDetecting(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const coordPair = `${lat},${lng}`;

        let formattedAddress = `GPS (${lat}, ${lng})`;
        let resolvedCity: string | undefined;
        let resolvedState: string | undefined;
        let resolvedPin: string | undefined;

        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=en`,
            {
              headers: {
                Accept: 'application/json',
              },
            }
          );
          if (resp.ok) {
            const data = (await resp.json()) as {
              display_name?: string;
              address?: {
                road?: string;
                suburb?: string;
                neighbourhood?: string;
                village?: string;
                town?: string;
                city?: string;
                county?: string;
                state_district?: string;
                state?: string;
                postcode?: string;
              };
            };
            const addr = data.address || {};
            resolvedCity =
              addr.town || addr.city || addr.village || addr.county || addr.state_district;
            resolvedState = addr.state;
            const rawPin = (addr.postcode || '').replace(/[^0-9]/g, '');
            if (/^[1-9][0-9]{5}$/.test(rawPin)) {
              resolvedPin = rawPin;
            }
            if (data.display_name) {
              formattedAddress = `${data.display_name} [GPS: ${lat}, ${lng}]`;
            }
          }
        } catch {
          // Keep exact GPS coordinate string if reverse geocoding is unreachable
        }

        const result: ResolvedGpsLocation = {
          latitude: lat,
          longitude: lng,
          formattedAddress,
          city: resolvedCity,
          state: resolvedState,
          pincode: resolvedPin,
          mapsQuery: coordPair,
        };

        onLocationResolved(result);
        setIsDetecting(false);
        setGpsNotice({
          type: 'success',
          text: t(
            `GPS लोकेशन मिल गई (${lat}, ${lng})${resolvedPin ? ` • पिनकोड: ${resolvedPin}` : ''}`,
            `GPS Location Detected (${lat}, ${lng})${resolvedPin ? ` • Pincode: ${resolvedPin}` : ''}`
          ),
        });
      },
      (err) => {
        setIsDetecting(false);
        const msg =
          err.code === 1
            ? t(
                'लोकेशन अनुमति अस्वीकार की गई। कृपया ब्राउज़र में Location Permission चालू करें या पता हाथ से भरें।',
                'Location permission was denied. Please allow browser location access or enter your address manually.'
              )
            : t(
                'वर्तमान GPS सिग्नल प्राप्त नहीं हो सका। कृपया पता मैन्युअल रूप से दर्ज करें।',
                'Unable to acquire current GPS coordinates. Please enter your address manually.'
              );
        setGpsNotice({ type: 'error', text: msg });
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  };

  return (
    <div style={{ marginTop: '0.45rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-outline"
          style={{
            padding: '0.4rem 0.85rem',
            minHeight: 38,
            fontSize: '0.84rem',
            borderColor: 'var(--nitya-deep-emerald)',
            color: 'var(--nitya-deep-emerald)',
          }}
          onClick={handleDetectGps}
          disabled={isDetecting}
        >
          📍{' '}
          {isDetecting
            ? t('GPS लोकेशन खोजी जा रही है...', 'Detecting GPS Location...')
            : buttonLabelHi && buttonLabelEn
              ? t(buttonLabelHi, buttonLabelEn)
              : t(
                  'मेरी वर्तमान GPS लोकेशन चुनें (Use Current Location)',
                  'Use My Current GPS Location'
                )}
        </button>

        {gpsNotice && (
          <span
            style={{
              fontSize: '0.82rem',
              fontWeight: 600,
              color:
                gpsNotice.type === 'success'
                  ? 'var(--nitya-success-green)'
                  : 'var(--nitya-emergency-coral)',
            }}
          >
            {gpsNotice.text}
          </span>
        )}
      </div>
    </div>
  );
};
