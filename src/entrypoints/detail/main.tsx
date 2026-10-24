import { render } from 'preact';
import '@/ui/base.css';
import '@/ui/page.css';
import './detail.css';
import { Detail } from './Detail';

render(<Detail />, document.getElementById('app')!);
