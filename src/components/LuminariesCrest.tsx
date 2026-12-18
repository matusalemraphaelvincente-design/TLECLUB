import React, { useState } from 'react';
import { Award } from 'lucide-react';

export function LuminariesCrest({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <img
      src="/assets/aistudio/Luminaries_final__1__587f7bfa.png"
      alt="THE LUMINARIES Crest"
      className={`object-cover rounded-lg select-none ${className}`}
    />
  );
}

interface EditorialImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export function EditorialImage({
  src,
  alt,
  className = '',
  fallbackTitle = 'THE LUMINARIES',
}: EditorialImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-emerald-50 p-6 text-center ${className}`}
      >
        <Award className="w-8 h-8 text-amber-400 mb-2" />
        <span className="text-xs font-medium tracking-wide text-emerald-100">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
