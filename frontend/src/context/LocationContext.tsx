'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useAuth } from './AuthContext';

export interface AppLocation {
  lat: number | null;
  lng: number | null;
  city: string;
  state: string;
  country: string;
  formattedAddress: string;
}

interface LocationContextType {
  location: AppLocation;
  // False until mounted: SSR cannot know localStorage, so city-dependent text
  // is hidden for the first paint instead of flashing the default.
  ready: boolean;
  isDetecting: boolean;
  detectionError: string | null;
  isLocationEnabled: boolean;
  detectLocation: () => Promise<void>;
  setLocation: (location: Partial<AppLocation>) => void;
  clearLocation: () => void;
}

const LocationContext = createContext<LocationContextType | undefined>(undefined);

// One key for the city the customer picked, read before the first fetch so a
// refresh never flashes the default "Select Location".
const CITY_STORAGE_KEY = 'vibechops_city_v1';
// Kept for coordinates detected by the browser (and as a migration source).
const LEGACY_LOCATION_KEY = 'userLocation';

const DEFAULT_LOCATION: AppLocation = {
  lat: null,
  lng: null,
  city: '',
  state: '',
  country: 'Nigeria',
  formattedAddress: '',
};

const nigerianStates = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa',
  'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti',
  'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina',
  'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo',
  'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'
];

function readStoredLocation(): AppLocation {
  if (typeof window === 'undefined') return { ...DEFAULT_LOCATION };
  try {
    const storedCity = window.localStorage.getItem(CITY_STORAGE_KEY);
    if (storedCity) {
      const parsed = JSON.parse(storedCity);
      const city = String(parsed?.city || '').trim();
      if (city) {
        const state = String(parsed?.state || '').trim();
        return {
          ...DEFAULT_LOCATION,
          city,
          state,
          formattedAddress: parsed?.formattedAddress || `${city}${state && state !== city ? `, ${state}` : ''}, Nigeria`,
        };
      }
    }

    // Migrate a city saved by the previous geolocation-only format.
    const legacy = window.localStorage.getItem(LEGACY_LOCATION_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      const city = String(parsed?.city || '').trim();
      if (city) {
        return {
          ...DEFAULT_LOCATION,
          lat: typeof parsed.lat === 'number' ? parsed.lat : null,
          lng: typeof parsed.lng === 'number' ? parsed.lng : null,
          city,
          state: String(parsed.state || '').trim(),
          country: parsed.country || 'Nigeria',
          formattedAddress: parsed.formattedAddress || '',
        };
      }
    }
  } catch {
    // Corrupt or unavailable storage must not stop the app from rendering.
  }
  return { ...DEFAULT_LOCATION };
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Lazy initialiser: the stored city is in state for the first render and the
  // first data fetch, so there is no default-city flash.
  const [location, setLocationState] = useState<AppLocation>(readStoredLocation);
  const [ready, setReady] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectionError, setDetectionError] = useState<string | null>(null);

  useEffect(() => {
    setReady(true);
  }, []);

  // Persist the city/coordinates. Selecting a city must never delete the city
  // just because the browser has no coordinates for it.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (location.city) {
        window.localStorage.setItem(
          CITY_STORAGE_KEY,
          JSON.stringify({ city: location.city, state: location.state || '' })
        );
      } else {
        window.localStorage.removeItem(CITY_STORAGE_KEY);
      }
      if (location.lat !== null && location.lng !== null) {
        window.localStorage.setItem(LEGACY_LOCATION_KEY, JSON.stringify(location));
      } else {
        window.localStorage.removeItem(LEGACY_LOCATION_KEY);
      }
    } catch {
      // Private mode or a full quota: keep the in-memory selection.
    }
  }, [location.city, location.state, location.lat, location.lng]);

  // A saved profile city is a fallback only: the locally selected city wins.
  const profileAddress = (user?.address && user.address.city)
    ? user.address
    : (Array.isArray(user?.addresses)
      ? user.addresses.find((entry: any) => entry?.isDefault && entry?.city)
        || user.addresses.find((entry: any) => entry?.city)
      : null);
  const profileCity = String(profileAddress?.city || '').trim();
  const profileState = String(profileAddress?.state || '').trim();

  useEffect(() => {
    if (!profileCity || location.city) return;
    setLocationState((previous) => (
      previous.city
        ? previous
        : { ...previous, city: profileCity, state: profileState || previous.state }
    ));
  }, [profileCity, profileState, location.city]);

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?` +
        `lat=${lat}&lon=${lng}&format=json&addressdetails=1`
      );
      const data = await response.json();

      if (data && data.address) {
        const address = data.address;
        const city = address.city || address.town || address.village || '';
        const state = address.state || '';
        const country = address.country || 'Nigeria';

        // Check if it's in Nigeria
        if (country.toLowerCase().includes('nigeria') || nigerianStates.includes(state)) {
          return {
            city,
            state,
            country: 'Nigeria',
            formattedAddress: data.display_name || `${city}, ${state}, Nigeria`
          };
        }
      }
      return null;
    } catch (error) {
      console.error('Reverse geocoding error:', error);
      return null;
    }
  };

  const detectLocation = async () => {
    if (!navigator.geolocation) {
      setDetectionError('Geolocation is not supported by your browser');
      return;
    }

    setIsDetecting(true);
    setDetectionError(null);

    return new Promise<void>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords;

          // Reverse geocode to get city and state
          const addressData = await reverseGeocode(latitude, longitude);

          if (addressData) {
            setLocationState({
              lat: latitude,
              lng: longitude,
              city: addressData.city,
              state: addressData.state,
              country: addressData.country,
              formattedAddress: addressData.formattedAddress,
            });
            setDetectionError(null);
            resolve();
          } else {
            setDetectionError('Unable to detect your location in Nigeria. Please select your city manually.');
            reject(new Error('Location not in Nigeria'));
          }

          setIsDetecting(false);
        },
        (error) => {
          setIsDetecting(false);
          let errorMessage = 'Unable to detect your location';

          switch (error.code) {
            case error.PERMISSION_DENIED:
              errorMessage = 'Location permission denied. Please enable location access or select your city manually.';
              break;
            case error.POSITION_UNAVAILABLE:
              errorMessage = 'Location information unavailable. Please select your city manually.';
              break;
            case error.TIMEOUT:
              errorMessage = 'Location request timed out. Please try again or select your city manually.';
              break;
          }

          setDetectionError(errorMessage);
          reject(error);
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 300000, // 5 minutes
        }
      );
    });
  };

  const setLocation = (newLocation: Partial<AppLocation>) => {
    setLocationState(prev => ({ ...prev, ...newLocation }));
  };

  const clearLocation = () => {
    setLocationState({ ...DEFAULT_LOCATION });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(CITY_STORAGE_KEY);
        window.localStorage.removeItem(LEGACY_LOCATION_KEY);
      } catch {
        // Ignore unavailable storage.
      }
    }
  };

  const isLocationEnabled = Boolean(
    location.city || (location.lat !== null && location.lng !== null)
  );

  const value: LocationContextType = {
    location,
    ready,
    isDetecting,
    detectionError,
    isLocationEnabled,
    detectLocation,
    setLocation,
    clearLocation,
  };

  return (
    <LocationContext.Provider value={value}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation() {
  const context = useContext(LocationContext);
  if (context === undefined) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return context;
}
