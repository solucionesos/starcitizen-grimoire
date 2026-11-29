import React, { useState } from 'react';

export const DEFAULT_CHARACTER_PORTRAIT = '/characters/sectario.png';

export interface CharacterPortraitProps {
  src?: string | null;
  alt: string;
  size?: number | string;
  shape?: 'circle' | 'rounded' | 'card';
  borderColor?: string;
  borderWidth?: number;
  boxShadow?: string;
  style?: React.CSSProperties;
  className?: string;
}

/**
 * Renderiza el retrato de personaje de la flota encuadrado de la cintura para arriba
 * (mitad superior de la imagen) para preservar la maquetación y mostrar el rostro/armadura.
 */
const CharacterPortrait: React.FC<CharacterPortraitProps> = ({
  src,
  alt,
  size = 40,
  shape = 'circle',
  borderColor = 'var(--secondary)',
  borderWidth = 2,
  boxShadow,
  style,
  className,
}) => {
  const normalizedSrc =
    src && src.startsWith('/characters/') ? src : DEFAULT_CHARACTER_PORTRAIT;
  const [currentSrc, setCurrentSrc] = useState<string>(normalizedSrc);

  React.useEffect(() => {
    setCurrentSrc(
      src && src.startsWith('/characters/') ? src : DEFAULT_CHARACTER_PORTRAIT
    );
  }, [src]);

  const radius =
    shape === 'circle' ? '50%' : shape === 'rounded' ? '8px' : '4px';

  const dimensionStyle: React.CSSProperties =
    typeof size === 'number'
      ? { width: `${size}px`, height: `${size}px` }
      : { width: size, height: size };

  return (
    <div
      className={className}
      style={{
        ...dimensionStyle,
        borderRadius: radius,
        overflow: 'hidden',
        flexShrink: 0,
        border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : undefined,
        boxShadow,
        backgroundColor: 'rgba(10, 4, 5, 0.9)',
        position: 'relative',
        ...style,
      }}
    >
      <img
        src={currentSrc}
        alt={alt}
        loading="lazy"
        onError={() => {
          if (currentSrc !== DEFAULT_CHARACTER_PORTRAIT) {
            setCurrentSrc(DEFAULT_CHARACTER_PORTRAIT);
          }
        }}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'cover',
          objectPosition: '50% 8%',
          transform: 'scale(1.22)',
          transformOrigin: '50% 10%',
        }}
      />
    </div>
  );
};

export default CharacterPortrait;
