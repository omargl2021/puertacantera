import { useId } from 'react';
import { ENTRY_PASS_TEMPLATE_URL } from '../data/seedData';
import type { House, PortalUser, ScannedResidentData, VehicleQrCode } from '../types/portal';
import {
  buildQrMatrix,
  buildVehicleScanUrl,
  createScannedResidentData,
} from '../utils/portalLogic';
import { QrCodeSvg } from './QrCodeSvg';

export const CORBATIN_WIDTH_CM = 9;
export const CORBATIN_HEIGHT_CM = 15.2;

// Exact measured pixel geometry of qr_f5b52fbd.png (987 x 1668 px)
const TEMPLATE_W = 987;
const TEMPLATE_H = 1668;

// Inner white square inside the beveled metallic gold QR frame (x: 265..731, y: 715..1170)
const QR_BOX_LEFT_PCT = 26.85;
const QR_BOX_TOP_PCT = 42.87;
const QR_BOX_WIDTH_PCT = 47.15;
const QR_BOX_HEIGHT_PCT = 27.28;

// Baked-in sample code strip ("PCR001") cleanly masked with real plaster texture from y: 89.7%..98.3%
const CODE_PATCH_LEFT_PCT = 14;
const CODE_PATCH_TOP_PCT = 81.1;
const CODE_PATCH_WIDTH_PCT = 72;
const CODE_PATCH_HEIGHT_PCT = 8.6;
const TEXTURE_SOURCE_TOP_PCT = 89.7;

function formatCorbatinSubCaption(user: PortalUser, vehicle: VehicleQrCode): string {
  const plate = vehicle.plate?.trim();
  if (plate) {
    return user.vehicleQrCodes.length > 1
      ? `${vehicle.label.toUpperCase()} · ${plate.toUpperCase()}`
      : plate.toUpperCase();
  }
  if (user.vehicleQrCodes.length > 1) {
    return vehicle.label.toUpperCase();
  }
  return '';
}

interface CorbatinCardProps {
  user: PortalUser;
  vehicle: VehicleQrCode;
  house: House | null;
  /** 'exact' renders literal 9cm x 15.2cm physical CSS size; 'fluid' fills parent width keeping native 987:1668 aspect ratio */
  sizing?: 'exact' | 'fluid';
  className?: string;
  onScanQr?: (data: ScannedResidentData) => void;
  testId?: string;
}

export function CorbatinCard({
  user,
  vehicle,
  house,
  sizing = 'fluid',
  className = '',
  onScanQr,
  testId,
}: CorbatinCardProps) {
  const rawId = useId();
  const textGradId = `corbatin-gold-text-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scanUrl = buildVehicleScanUrl(user, vehicle, house);
  const scanData = createScannedResidentData(user, vehicle, house);

  const accessCode = (user.residentKey || vehicle.code).toUpperCase();
  const subCaption = formatCorbatinSubCaption(user, vehicle);
  const codeFontSize = accessCode.length <= 6 ? 124 : accessCode.length <= 8 ? 104 : 86;

  return (
    <div
      data-testid={testId}
      className={`relative flex items-center justify-center overflow-hidden select-none ${
        sizing === 'fluid' ? 'aspect-[987/1668] w-full' : ''
      } ${className}`}
      style={
        sizing === 'exact'
          ? { width: `${CORBATIN_WIDTH_CM}cm`, height: `${CORBATIN_HEIGHT_CM}cm` }
          : undefined
      }
    >
      {/* Aspect-locked template wrapper guarantees sub-pixel alignment with the embossed gold frame */}
      <div
        className="relative h-full w-full"
        style={{ aspectRatio: `${TEMPLATE_W} / ${TEMPLATE_H}` }}
      >
        <img
          src={ENTRY_PASS_TEMPLATE_URL}
          alt="Diseño oficial corbatín Puerta Cantera Residencial"
          className="block h-full w-full object-fill select-none"
        />

        {/* Real scannable metallic bronze-gold QR code positioned exactly inside the embossed gold square */}
        <button
          type="button"
          onClick={() => onScanQr?.(scanData)}
          title="Escanear / ver datos del residente"
          aria-label={`Escanear QR de ${user.name} (${vehicle.label})`}
          className="absolute overflow-hidden bg-[#FAF9F7] p-[2.2%] transition-transform hover:scale-[1.015] focus-visible:ring-2 focus-visible:ring-gold"
          style={{
            left: `${QR_BOX_LEFT_PCT}%`,
            top: `${QR_BOX_TOP_PCT}%`,
            width: `${QR_BOX_WIDTH_PCT}%`,
            height: `${QR_BOX_HEIGHT_PCT}%`,
          }}
        >
          <QrCodeSvg
            code={scanUrl}
            fillContainer
            tone="bronze"
            background="#FAF9F7"
            className="block h-full w-full"
          />
        </button>

        {/* Seamless plaster texture patch cloned from the clean lower band of qr_f5b52fbd.png over the baked-in sample code */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute overflow-hidden"
          style={{
            left: `${CODE_PATCH_LEFT_PCT}%`,
            top: `${CODE_PATCH_TOP_PCT}%`,
            width: `${CODE_PATCH_WIDTH_PCT}%`,
            height: `${CODE_PATCH_HEIGHT_PCT}%`,
          }}
        >
          <img
            src={ENTRY_PASS_TEMPLATE_URL}
            alt=""
            className="pointer-events-none absolute max-w-none select-none"
            style={{
              width: `${(100 / CODE_PATCH_WIDTH_PCT) * 100}%`,
              height: `${(100 / CODE_PATCH_HEIGHT_PCT) * 100}%`,
              left: `${-(CODE_PATCH_LEFT_PCT / CODE_PATCH_WIDTH_PCT) * 100}%`,
              top: `${-(TEXTURE_SOURCE_TOP_PCT / CODE_PATCH_HEIGHT_PCT) * 100}%`,
            }}
          />
        </div>

        {/* Dynamic embossed bronze-gold classical serif access code */}
        <svg
          viewBox="0 0 710 142"
          aria-label={`Código de acceso ${accessCode}`}
          className="pointer-events-none absolute"
          style={{
            left: `${CODE_PATCH_LEFT_PCT}%`,
            top: `${CODE_PATCH_TOP_PCT}%`,
            width: `${CODE_PATCH_WIDTH_PCT}%`,
            height: `${CODE_PATCH_HEIGHT_PCT}%`,
          }}
        >
          <defs>
            <linearGradient id={textGradId} x1="0" y1="0" x2="710" y2="142" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#B88E4E" />
              <stop offset="28%" stopColor="#7E5522" />
              <stop offset="52%" stopColor="#A57839" />
              <stop offset="78%" stopColor="#5B3812" />
              <stop offset="100%" stopColor="#3E2208" />
            </linearGradient>
          </defs>
          {/* Subtle light highlight & depth shadow to mirror the embossed metallic foil */}
          <text
            x="355"
            y="108"
            textAnchor="middle"
            fontFamily="'Cormorant Garamond', Georgia, 'Times New Roman', serif"
            fontWeight="600"
            fontSize={codeFontSize}
            letterSpacing="4"
            fill="#F6E8D0"
            fillOpacity="0.55"
            transform="translate(0, 2)"
          >
            {accessCode}
          </text>
          <text
            x="355"
            y="108"
            textAnchor="middle"
            fontFamily="'Cormorant Garamond', Georgia, 'Times New Roman', serif"
            fontWeight="600"
            fontSize={codeFontSize}
            letterSpacing="4"
            fill={`url(#${textGradId})`}
          >
            {accessCode}
          </text>
        </svg>

        {/* Subtle wide-tracked bronze vehicle plate/index line matching the RESIDENCIAL typography */}
        {subCaption && (
          <svg
            viewBox="0 0 750 48"
            aria-label={subCaption}
            className="pointer-events-none absolute"
            style={{
              left: '12%',
              top: '90.6%',
              width: '76%',
              height: '3.2%',
            }}
          >
            <text
              x="375"
              y="32"
              textAnchor="middle"
              fontFamily="'Plus Jakarta Sans', -apple-system, sans-serif"
              fontWeight="600"
              fontSize="24"
              letterSpacing="7"
              fill="#6B481E"
              fillOpacity="0.86"
            >
              {subCaption}
            </text>
          </svg>
        )}
      </div>
    </div>
  );
}

/**
 * Exports a print-ready 300 DPI PNG at exact 9 cm width x 15.2 cm height (1063 x 1796 px).
 */
export async function exportCorbatinPng(
  user: PortalUser,
  vehicle: VehicleQrCode,
  house: House | null,
): Promise<string> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback serif font if fonts API fails
    }
  }

  // 9 cm / 2.54 * 300 = 1063 px; 15.21 cm / 2.54 * 300 = 1796 px (exact 987:1668 aspect ratio)
  const canvasW = 1063;
  const canvasH = 1796;
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  const templateImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la plantilla del corbatín.'));
    img.src = ENTRY_PASS_TEMPLATE_URL;
  });

  ctx.drawImage(templateImg, 0, 0, canvasW, canvasH);

  // 1. Draw real ISO 18004 metallic bronze-gold QR inside the embossed gold square frame
  const scanUrl = buildVehicleScanUrl(user, vehicle, house);
  const matrix = buildQrMatrix(scanUrl);
  const qrX = Math.round((QR_BOX_LEFT_PCT / 100) * canvasW);
  const qrY = Math.round((QR_BOX_TOP_PCT / 100) * canvasH);
  const qrW = Math.round((QR_BOX_WIDTH_PCT / 100) * canvasW);
  const qrH = Math.round((QR_BOX_HEIGHT_PCT / 100) * canvasH);

  ctx.fillStyle = '#FAF9F7';
  ctx.fillRect(qrX, qrY, qrW, qrH);

  const pad = Math.round(Math.min(qrW, qrH) * 0.068);
  const drawSquare = Math.min(qrW, qrH) - pad * 2;
  const startX = qrX + (qrW - drawSquare) / 2;
  const startY = qrY + (qrH - drawSquare) / 2;
  const cells = matrix.length;
  const cellSize = drawSquare / cells;

  const qrGrad = ctx.createLinearGradient(startX, startY, startX + drawSquare, startY + drawSquare);
  qrGrad.addColorStop(0, '#9B6E33');
  qrGrad.addColorStop(0.28, '#6D4619');
  qrGrad.addColorStop(0.52, '#8E6128');
  qrGrad.addColorStop(0.78, '#52310E');
  qrGrad.addColorStop(1, '#3B2108');
  ctx.fillStyle = qrGrad;

  for (let r = 0; r < cells; r += 1) {
    for (let c = 0; c < cells; c += 1) {
      if (matrix[r][c]) {
        ctx.fillRect(
          startX + c * cellSize,
          startY + r * cellSize,
          Math.ceil(cellSize),
          Math.ceil(cellSize),
        );
      }
    }
  }

  // 2. Seamlessly patch the baked-in sample code using clean plaster texture right below it
  const srcW = templateImg.naturalWidth;
  const srcH = templateImg.naturalHeight;
  ctx.drawImage(
    templateImg,
    Math.round((CODE_PATCH_LEFT_PCT / 100) * srcW),
    Math.round((TEXTURE_SOURCE_TOP_PCT / 100) * srcH),
    Math.round((CODE_PATCH_WIDTH_PCT / 100) * srcW),
    Math.round((CODE_PATCH_HEIGHT_PCT / 100) * srcH),
    Math.round((CODE_PATCH_LEFT_PCT / 100) * canvasW),
    Math.round((CODE_PATCH_TOP_PCT / 100) * canvasH),
    Math.round((CODE_PATCH_WIDTH_PCT / 100) * canvasW),
    Math.round((CODE_PATCH_HEIGHT_PCT / 100) * canvasH),
  );

  // 3. Render dynamic metallic bronze-gold serif access code
  const accessCode = (user.residentKey || vehicle.code).toUpperCase();
  const fontSize = accessCode.length <= 6 ? 132 : accessCode.length <= 8 ? 110 : 90;
  const codeBaselineY = Math.round(0.876 * canvasH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 ${fontSize}px "Cormorant Garamond", Georgia, "Times New Roman", serif`;

  // Subtle metallic emboss highlight
  ctx.fillStyle = 'rgba(246, 232, 208, 0.55)';
  ctx.fillText(accessCode, canvasW / 2, codeBaselineY + 2);

  const textGrad = ctx.createLinearGradient(
    canvasW * 0.2,
    codeBaselineY - fontSize,
    canvasW * 0.8,
    codeBaselineY,
  );
  textGrad.addColorStop(0, '#B88E4E');
  textGrad.addColorStop(0.28, '#7E5522');
  textGrad.addColorStop(0.52, '#A57839');
  textGrad.addColorStop(0.78, '#5B3812');
  textGrad.addColorStop(1, '#3E2208');
  ctx.fillStyle = textGrad;
  ctx.fillText(accessCode, canvasW / 2, codeBaselineY);

  // 4. Optional subtle wide-tracked bronze caption for plate / multi-vehicle identification
  const subCaption = formatCorbatinSubCaption(user, vehicle);
  if (subCaption) {
    ctx.fillStyle = 'rgba(107, 72, 30, 0.86)';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    const spaced = subCaption.split('').join('\u200A');
    ctx.fillText(spaced, canvasW / 2, Math.round(0.928 * canvasH));
  }

  return canvas.toDataURL('image/png');
}
