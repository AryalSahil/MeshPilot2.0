import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MeshPilot ErrorBoundary caught:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      let friendly = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed.error) {
          friendly = `Database access error (${parsed.operationType ?? 'operation'} on ${
            parsed.path ?? 'collection'
          }): ${parsed.error}`;
        }
      } catch {
        // Plain error message
      }

      return (
        <div className="min-h-screen bg-[#F7F7F7] text-[#111111] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E5E5E5] rounded-2xl p-7 space-y-4 shadow-[0_12px_36px_rgba(0,0,0,0.06)]">
            <div className="flex items-center gap-3 text-black">
              <div className="w-9 h-9 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-black" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-black">
                Application Recovery Required
              </h2>
            </div>
            <p className="text-sm text-[#666666] leading-relaxed break-words">{friendly}</p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-black hover:bg-[#222222] text-white transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
