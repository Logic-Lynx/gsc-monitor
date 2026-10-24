import { render } from 'preact';
import '@/ui/base.css';
import '@/ui/page.css';
import './onboarding.css';
import { Onboarding } from './Onboarding';

render(<Onboarding />, document.getElementById('app')!);
