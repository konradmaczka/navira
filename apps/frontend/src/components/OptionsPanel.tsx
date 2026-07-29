type OptionsPanelProps = {
  open: boolean;
  onToggle: () => void;
};

export function OptionsPanel({ open, onToggle }: OptionsPanelProps) {
  return (
    <aside className={`options-panel${open ? ' options-panel--open' : ''}`}>
      <button
        type="button"
        className="options-panel__toggle"
        onClick={onToggle}
        aria-label={open ? 'Hide options' : 'Show options'}
      >
        {open ? '‹' : '›'}
      </button>
      {open && (
        <div className="options-panel__content">
          <h2 className="options-panel__title">Opcje</h2>
          <p className="options-panel__placeholder">Placeholder</p>
        </div>
      )}
    </aside>
  );
}
