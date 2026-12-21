import React, { useRef } from 'react';
import {
  Compass,
  Leaf,
  Mountain,
  Sparkles,
  Sun,
  Upload,
  User,
  X,
} from 'lucide-react';

export interface AvatarPresetOption {
  id: string;
  label: string;
  bgClass: string;
  iconClass: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}

export const AVATAR_PRESETS: AvatarPresetOption[] = [
  {
    id: 'teal_compass',
    label: 'Compass',
    bgClass: 'bg-teal-700',
    iconClass: 'text-white',
    Icon: Compass,
  },
  {
    id: 'indigo_user',
    label: 'Minimal',
    bgClass: 'bg-slate-800',
    iconClass: 'text-white',
    Icon: User,
  },
  {
    id: 'amber_sun',
    label: 'Sun',
    bgClass: 'bg-amber-600',
    iconClass: 'text-white',
    Icon: Sun,
  },
  {
    id: 'emerald_leaf',
    label: 'Leaf',
    bgClass: 'bg-emerald-700',
    iconClass: 'text-white',
    Icon: Leaf,
  },
  {
    id: 'sky_mountain',
    label: 'Peak',
    bgClass: 'bg-sky-700',
    iconClass: 'text-white',
    Icon: Mountain,
  },
  {
    id: 'violet_spark',
    label: 'Spark',
    bgClass: 'bg-indigo-700',
    iconClass: 'text-white',
    Icon: Sparkles,
  },
];

export const DEFAULT_AVATAR_PRESET = 'teal_compass';

function getPreset(presetId?: string): AvatarPresetOption {
  return (
    AVATAR_PRESETS.find((p) => p.id === presetId) ?? AVATAR_PRESETS[0]
  );
}

interface AvatarBadgeProps {
  avatarPreset?: string;
  avatarDataUrl?: string;
  username?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  avatarPreset,
  avatarDataUrl,
  username,
  size = 'sm',
  className = '',
}) => {
  const sizeClass =
    size === 'lg'
      ? 'w-12 h-12'
      : size === 'md'
        ? 'w-10 h-10'
        : 'w-9 h-9';
  const iconSizeClass =
    size === 'lg'
      ? 'w-6 h-6'
      : size === 'md'
        ? 'w-5 h-5'
        : 'w-4 h-4';

  if (avatarDataUrl && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(avatarDataUrl)) {
    return (
      <img
        src={avatarDataUrl}
        alt={username ? `${username} icon` : 'Profile icon'}
        className={`${sizeClass} rounded-full object-cover border border-white/80 shadow-sm shrink-0 ${className}`}
      />
    );
  }

  const preset = getPreset(avatarPreset);
  const Icon = preset.Icon;
  return (
    <span
      className={`${sizeClass} ${preset.bgClass} ${preset.iconClass} rounded-full inline-flex items-center justify-center border border-white/75 shadow-sm shrink-0 ${className}`}
      aria-hidden="true"
    >
      <Icon className={iconSizeClass} />
    </span>
  );
};

async function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (size - drawW) / 2;
        const dy = (size - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface ProfileAvatarPickerProps {
  avatarPreset?: string;
  avatarDataUrl?: string;
  username?: string;
  compact?: boolean;
  onChange: (next: { avatarPreset?: string; avatarDataUrl?: string }) => void;
}

export const ProfileAvatarPicker: React.FC<ProfileAvatarPickerProps> = ({
  avatarPreset,
  avatarDataUrl,
  username,
  compact = false,
  onChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activePreset = avatarPreset || DEFAULT_AVATAR_PRESET;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      onChange({ avatarPreset: activePreset, avatarDataUrl: dataUrl });
    } catch {
      // Ignore unreadable image
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <AvatarBadge
        avatarPreset={activePreset}
        avatarDataUrl={avatarDataUrl}
        username={username}
        size={compact ? 'md' : 'lg'}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {AVATAR_PRESETS.map((preset) => {
          const Icon = preset.Icon;
          const selected = !avatarDataUrl && activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              title={preset.label}
              aria-label={`Choose ${preset.label} icon`}
              aria-pressed={selected}
              onClick={() => onChange({ avatarPreset: preset.id, avatarDataUrl: undefined })}
              className={`w-8 h-8 rounded-full inline-flex items-center justify-center transition-all cursor-pointer ${preset.bgClass} ${preset.iconClass} ${
                selected
                  ? 'ring-2 ring-offset-2 ring-teal-700 scale-105'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </button>
          );
        })}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full glass-subpanel hover:bg-white/90 text-[11px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3 h-3" aria-hidden="true" />
          <span>Upload</span>
        </button>

        {avatarDataUrl && (
          <button
            type="button"
            onClick={() => onChange({ avatarPreset: activePreset, avatarDataUrl: undefined })}
            aria-label="Remove uploaded icon"
            title="Use default icon"
            className="w-7 h-7 rounded-full bg-white/70 hover:bg-white border border-slate-200/80 inline-flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
