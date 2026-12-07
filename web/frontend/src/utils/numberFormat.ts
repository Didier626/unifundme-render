/**
 * Formatea un número con separadores de miles (puntos como 1.000)
 * @param value - Número a formatear
 * @returns Número formateado con puntos
 */
export const formatNumberSpanish = (value: number | string | undefined | null): string => {
  if (value === undefined || value === null || value === '') return '';
  const num = typeof value === 'string' ? parseLocalizedNumber(value) : value;
  if (num === null || !Number.isFinite(num)) return '';
  return new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(num);
};

/**
 * Remueve puntos de un número formateado
 * @param value - String con puntos a parsear
 * @returns Número sin formato
 */
export const parseNumberSpanish = (value: string): number => {
  return parseLocalizedNumber(value) ?? 0;
};

export const parseLocalizedNumber = (value: string): number | null => {
  const normalized = value.trim().replace(/\s/g, '');
  if (!normalized) return null;

  const hasComma = normalized.includes(',');
  const dotCount = (normalized.match(/\./g) ?? []).length;
  let integerPart = normalized;
  let decimalPart = '';

  if (hasComma) {
    if ((normalized.match(/,/g) ?? []).length !== 1) return null;
    [integerPart, decimalPart] = normalized.split(',');
    if (dotCount && !/^\d{1,3}(\.\d{3})+$/.test(integerPart)) return null;
    integerPart = integerPart.replace(/\./g, '');
  } else if (dotCount > 1) {
    if (!/^\d{1,3}(\.\d{3})+$/.test(integerPart)) return null;
    integerPart = integerPart.replace(/\./g, '');
  } else if (dotCount === 1) {
    const [whole, fraction] = normalized.split('.');
    if (fraction.length === 3 && /^\d{1,3}$/.test(whole)) {
      integerPart = whole + fraction;
    } else {
      integerPart = whole;
      decimalPart = fraction;
    }
  }

  if (!/^\d+$/.test(integerPart) || (decimalPart && !/^\d{1,2}$/.test(decimalPart))) return null;
  const parsed = Number(`${integerPart}.${decimalPart || '0'}`);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Formatea un número con separadores de miles (comas)
 * @param value - Número a formatear
 * @returns Número formateado con comas
 */
export const formatNumberWithCommas = (value: number | string): string => {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num)) return '';
  return Math.floor(num).toLocaleString('en-US');
};

/**
 * Remueve comas de un número formateado
 * @param value - String con comas a parsear
 * @returns Número sin formato
 */
export const parseFormattedNumber = (value: string): number => {
  return parseInt(value.replace(/,/g, ''), 10) || 0;
};

/**
 * Valida si un número es positivo y mayor que cero
 * @param value - Número a validar
 * @returns true si el número es válido
 */
export const isValidAmount = (value: number): boolean => {
  return value > 0;
};

/**
 * Valida si una fecha es en el futuro (estrictamente, no permite hoy)
 * @param dateString - String con formato ISO o datetime-local
 * @returns true si la fecha es en el futuro
 */
export const isFutureDate = (dateString: string): boolean => {
  if (!dateString) return true;
  const date = new Date(dateString);
  const now = new Date();
  return date > now;
};

