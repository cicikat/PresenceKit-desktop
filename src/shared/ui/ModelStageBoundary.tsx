import { Component, type ReactNode } from 'react';

interface Props {
  children: (fail: () => void) => ReactNode;
  fallback: (retry: () => void) => ReactNode;
  onFailedChange?: (failed: boolean) => void;
}

export class ModelStageBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidMount() { this.props.onFailedChange?.(this.state.failed); }

  componentDidUpdate(_: Props, previous: { failed: boolean }) {
    if (this.state.failed !== previous.failed) this.props.onFailedChange?.(this.state.failed);
  }

  private fail = () => this.setState({ failed: true });

  private observe = (host: HTMLDivElement | null) => {
    if (!host) return;
    host.addEventListener('webglcontextlost', this.fail, true);
    return () => host.removeEventListener('webglcontextlost', this.fail, true);
  };

  render() {
    if (this.state.failed) return this.props.fallback(() => this.setState({ failed: false }));
    return <div ref={this.observe} style={{ width: '100%', height: '100%' }}>
      {this.props.children(this.fail)}
    </div>;
  }
}
