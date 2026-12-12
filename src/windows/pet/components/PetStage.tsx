import { Component, useEffect, useState } from 'react';
import { t } from '../../../shared/i18n';
import { loadPetVisualStyle, subscribePetVisualStyle, type PetVisualStyle } from '../../../shared/pet/petVisualStyle';
import type { PetRendererProps } from '../../../shared/pet/petRenderer';
import { ParticleCanvas } from '../../../shared/pet/ParticleCanvas';
import { Live2DStage } from './Live2DStage';
import { Model3DStage } from './Model3DStage';

class ModelBoundary extends Component<PetRendererProps & { style: 'live2d' | 'model3d' }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  private fail = () => this.setState({ failed: true });

  private observe = (host: HTMLDivElement | null) => {
    if (!host) return;
    host.addEventListener('webglcontextlost', this.fail, true);
    return () => host.removeEventListener('webglcontextlost', this.fail, true);
  };

  render() {
    const { style, ...props } = this.props;
    if (this.state.failed) {
      return <>
        <ParticleCanvas {...props} />
        <button type="button" data-pet-fallback onClick={() => this.setState({ failed: false })}>
          {t('pet.retryStage')}
        </button>
      </>;
    }
    const Renderer = style === 'live2d' ? Live2DStage : Model3DStage;
    return <div ref={this.observe} style={{ width: '100%', height: '100%' }}>
      <Renderer {...props} onFailure={this.fail} />
    </div>;
  }
}

export function PetStage(props: PetRendererProps) {
  const [style, setStyle] = useState<PetVisualStyle>(() => loadPetVisualStyle());
  useEffect(() => subscribePetVisualStyle(setStyle), []);

  if (style === 'live2d' || style === 'model3d') {
    return <ModelBoundary key={style} style={style} {...props} />;
  }
  return <ParticleCanvas {...props} />;
}
