import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabDefinition<Id extends string> {
  id: Id;
  label: string;
  panel: ReactNode;
}

interface Props<Id extends string> {
  label: string;
  tabs: TabDefinition<Id>[];
  value: Id;
  onChange: (id: Id) => void;
}

/** Tabs with arrow-key navigation. Every panel stays mounted so inputs and answers survive a switch. */
export function Tabs<Id extends string>({ label, tabs, value, onChange }: Props<Id>) {
  const buttons = useRef(new Map<Id, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const offsets: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
    let next: number;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key in offsets) next = (index + offsets[event.key]! + tabs.length) % tabs.length;
    else return;
    event.preventDefault();
    const target = tabs[next]!;
    onChange(target.id);
    buttons.current.get(target.id)?.focus();
  };

  return (
    <>
      <div className="panels">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tabpanel"
            id={`panel-${tab.id}`}
            aria-labelledby={`tab-${tab.id}`}
            hidden={tab.id !== value}
            tabIndex={0}
          >
            {tab.panel}
          </div>
        ))}
      </div>
      <div className="tabbar" role="tablist" aria-label={label}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => {
              if (node) buttons.current.set(tab.id, node);
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={tab.id === value}
            aria-controls={`panel-${tab.id}`}
            tabIndex={tab.id === value ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </>
  );
}
