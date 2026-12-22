import { useEffect, useRef } from 'react';

const FOCUSABLE = 'button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])';

/** Focus scope for the original div-based overlays. Native dialog uses showModal instead. */
export function useModalFocus(onClose: () => void, initialSelector?: string) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const root=ref.current;
    if(!root)return;
    const previous=document.activeElement as HTMLElement | null;
    const inerted: {element:HTMLElement; previous:boolean}[]=[];
    let node:HTMLElement=root;
    while(node.parentElement && node.parentElement!==document.body) {
      for(const sibling of Array.from(node.parentElement.children))if(sibling!==node&&sibling instanceof HTMLElement) {
        inerted.push({element:sibling,previous:sibling.inert}); sibling.inert=true;
      }
      node=node.parentElement;
    }
    const items=()=>Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter(element=>!element.closest('[inert]')&&element.getClientRects().length>0);
    const first=initialSelector?root.querySelector<HTMLElement>(initialSelector):null;
    (first??items()[0]??root).focus();
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close.current();return;}
      if(event.key!=='Tab')return;
      const focusable=items(), current=focusable.indexOf(document.activeElement as HTMLElement);
      if(!focusable.length){event.preventDefault();root.focus();return;}
      if(event.shiftKey&&(current<=0)){event.preventDefault();focusable.at(-1)?.focus();}
      else if(!event.shiftKey&&(current<0||current===focusable.length-1)){event.preventDefault();focusable[0].focus();}
    };
    const contain=(event:FocusEvent)=>{
      if(!root.contains(event.target as Node)) (items()[0]??root).focus();
    };
    document.addEventListener('keydown',key,true);document.addEventListener('focusin',contain);
    return ()=>{
      document.removeEventListener('keydown',key,true);document.removeEventListener('focusin',contain);
      inerted.forEach(item=>{item.element.inert=item.previous;});
      if(previous?.isConnected && !previous.closest('[inert]'))previous.focus();
    };
  }, []);
  return ref;
}
