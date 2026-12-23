import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Ocurrió un error inesperado.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0E0D14] text-[#F5F3F7] p-6">
          <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#16141F] p-6 text-center space-y-4">
            <h1 className="font-display text-xl font-semibold">
              Algo no salió como esperábamos
            </h1>
            <p className="text-sm text-[#A9A3B8]">
              Intenta recargar la aplicación para retomar tu conversación.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E87A90] text-[#0E0D14] text-sm font-semibold hover:opacity-90 transition cursor-pointer"
            >
              Recargar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
