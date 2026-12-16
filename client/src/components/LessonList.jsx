import { useLayoutEffect, useRef } from 'react';

export function LessonList({ children, count, label, className = '' }) {
  const listRef = useRef(null);
  const scrollable = count > 3;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!scrollable) {
      list.style.removeProperty('max-height');
      return;
    }

    const rows = Array.from(list.children).slice(0, 3);
    const lastRow = rows.at(-1);
    const updateHeight = () => {
      const height = lastRow.getBoundingClientRect().bottom
        - list.getBoundingClientRect().top + list.scrollTop;
      list.style.maxHeight = `${Math.ceil(height)}px`;
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    rows.forEach(row => observer.observe(row));
    return () => observer.disconnect();
  }, [scrollable, children]);

  return <ul ref={listRef} aria-label={label} tabIndex={scrollable ? 0 : undefined}
    className={`lesson-list grid gap-2 ${className}${scrollable ? ' overflow-y-auto pe-2' : ''}`}>
    {children}
  </ul>;
}
