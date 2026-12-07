export const DONOR_PROFILE_TYPES = {
  individual: { label: 'Donador individual', description: 'Persona que realiza aportes a título personal.' },
  institutional: { label: 'Donador institucional', description: 'Cuenta que se presenta como una empresa, fundación u otra organización que apoya campañas.' },
  angel: { label: 'Donador ángel', description: 'Persona que se identifica con el apoyo a emprendimientos en sus primeras etapas.' },
} as const;

export const DONOR_PROFILE_NOTE = 'El tipo de perfil es descriptivo: no cambia tus permisos ni las condiciones de tus aportes.';
