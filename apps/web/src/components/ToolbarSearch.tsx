import { Search } from 'lucide-react';
import type { InputHTMLAttributes } from 'react';

export function ToolbarSearch({ className = '', ...input }: InputHTMLAttributes<HTMLInputElement>) {
  return <label className={`kin-toolbar-search kin-search-surface ${className}`}>
    <Search size={16} aria-hidden="true" />
    <input {...input} type="search" />
  </label>;
}
