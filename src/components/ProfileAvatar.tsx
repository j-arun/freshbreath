import React from 'react';
import { AvatarPresetId } from '../types/profile';

export interface AvatarPresetMeta {
  id: AvatarPresetId;
  label: string;
  subtitle: string;
}

export const DEFAULT_AVATAR_ID: AvatarPresetId = 'breeze';

export const AVATAR_PRESETS: AvatarPresetMeta[] = [
  {
    id: 'breeze',
    label: 'Breeze',
    subtitle: 'Default calm horizon',
  },
  {
    id: 'crest',
    label: 'Crest',
    subtitle: 'Quiet summit geometry',
  },
  {
    id: 'grove',
    label: 'Grove',
    subtitle: 'Botanical canopy mark',
  },
  {
    id: 'compass',
    label: 'Meridian',
    subtitle: 'Warm compass rose',
  },
];

export function isValidAvatarId(raw: unknown): raw is AvatarPresetId {
  return raw === 'breeze' || raw === 'crest' || raw === 'grove' || raw === 'compass';
}

export function formatVaultOwnerName(username: string): string {
  const trimmed = username.trim();
  if (!trimmed) return 'User';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

interface ProfileAvatarProps {
  avatarId?: AvatarPresetId;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({
  avatarId,
  size = 'sm',
  className = '',
}) => {
  const resolved: AvatarPresetId = isValidAvatarId(avatarId) ? avatarId : DEFAULT_AVATAR_ID;

  const sizeClass =
    size === 'sm'
      ? 'w-7 h-7 rounded-lg'
      : size === 'md'
        ? 'w-10 h-10 rounded-xl'
        : 'w-12 h-12 rounded-xl';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden border border-white/80 shadow-xs ${sizeClass} ${className}`}
      aria-hidden="true"
    >
      {resolved === 'breeze' && (
        <svg viewBox="0 0 40 40" className="w-full h-full">
          <defs>
            <linearGradient id="fb-av-breeze" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0F766E" />
              <stop offset="100%" stopColor="#134E4A" />
            </linearGradient>
          </defs>
          <rect width="40" height="40" fill="url(#fb-av-breeze)" />
          <circle cx="20" cy="14" r="6" fill="#CCFBF1" />
          <path d="M9 34c1.5-6.5 5.8-10 11-10s9.5 3.5 11 10" fill="#99F6E4" opacity="0.92" />
          <path d="M4 28c6-2 10 2 16 0s10-2 16 0" stroke="#5EEAD4" strokeWidth="1.6" fill="none" opacity="0.7" />
        </svg>
      )}

      {resolved === 'crest' && (
        <svg viewBox="0 0 40 40" className="w-full h-full">
          <defs>
            <linearGradient id="fb-av-crest" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1E293B" />
              <stop offset="100%" stopColor="#0F172A" />
            </linearGradient>
          </defs>
          <rect width="40" height="40" fill="url(#fb-av-crest)" />
          <circle cx="28" cy="11" r="4" fill="#FDE68A" />
          <path d="M5 33L16 14l7 10 5-6 7 15H5z" fill="#E2E8F0" />
          <path d="M16 14l3.5 8-3.5 2.5L12.5 22z" fill="#94A3B8" opacity="0.45" />
        </svg>
      )}

      {resolved === 'grove' && (
        <svg viewBox="0 0 40 40" className="w-full h-full">
          <defs>
            <linearGradient id="fb-av-grove" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#115E59" />
              <stop offset="100%" stopColor="#14532D" />
            </linearGradient>
          </defs>
          <rect width="40" height="40" fill="url(#fb-av-grove)" />
          <path
            d="M28 9c-9 1-16 8-17 18 10-1 17-8 17-18z"
            fill="#D1FAE5"
          />
          <path
            d="M11 29c4-5 10-11 16-17"
            stroke="#065F46"
            strokeWidth="1.8"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="12" cy="12" r="2.2" fill="#A7F3D0" opacity="0.7" />
        </svg>
      )}

      {resolved === 'compass' && (
        <svg viewBox="0 0 40 40" className="w-full h-full">
          <defs>
            <linearGradient id="fb-av-compass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#92400E" />
              <stop offset="100%" stopColor="#451A03" />
            </linearGradient>
          </defs>
          <rect width="40" height="40" fill="url(#fb-av-compass)" />
          <circle cx="20" cy="20" r="11.5" stroke="#FDE68A" strokeWidth="1.5" fill="none" opacity="0.75" />
          <polygon points="20,9 23.2,20 20,17.5 16.8,20" fill="#FEF3C7" />
          <polygon points="20,31 23.2,20 20,22.5 16.8,20" fill="#F59E0B" />
          <circle cx="20" cy="20" r="2" fill="#FFFBEB" />
        </svg>
      )}
    </span>
  );
};
