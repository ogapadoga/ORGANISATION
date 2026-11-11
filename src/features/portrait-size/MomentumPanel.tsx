import { Icon } from "../../components/Icon";
import {
  DEFAULT_MOMENTUM,
  MOMENTUM_PRESETS,
  momentumPreset,
  type MomentumPreferences,
} from "./momentumPreferences";
import "./momentum-panel.css";

interface Props {
  value: MomentumPreferences;
  onChange: (value: MomentumPreferences) => void;
  onClose: () => void;
}
export function MomentumPanel({ value, onChange, onClose }: Props) {
  const preset = momentumPreset(value);
  return (
    <section
      className="momentum-panel"
      aria-label="Momentum Pan settings"
      onPointerUp={(event) => {
        // Mouse-adjusted sliders must release keyboard focus so Space can test the
        // canvas immediately. Keyboard edits keep normal range-key behavior.
        if (
          event.pointerType === "mouse" &&
          event.target instanceof HTMLInputElement
        )
          event.target.blur();
      }}
    >
      <header>
        <h2>Momentum Pan</h2>
        <button type="button" aria-label="Close Momentum Pan" onClick={onClose}>
          ×
        </button>
      </header>
      <p>
        Hold Space, drag the photo field, then release to try your settings.
      </p>
      <label className="momentum-enabled">
        <span>Momentum</span>
        <input
          type="checkbox"
          role="switch"
          checked={value.enabled}
          onChange={(event) =>
            onChange({ ...value, enabled: event.target.checked })
          }
        />
        <span>{value.enabled ? "On" : "Off"}</span>
      </label>
      <div className="momentum-presets" aria-label="Momentum presets">
        {Object.entries(MOMENTUM_PRESETS).map(([name, options]) => (
          <button
            type="button"
            key={name}
            aria-pressed={preset === name}
            onClick={() => onChange({ ...options })}
          >
            {name}
          </button>
        ))}
      </div>
      <span className="momentum-current">{preset}</span>
      <label className="momentum-control">
        <span>
          Throw speed <output>{(value.speed / 100).toFixed(2)}×</output>
        </span>
        <input
          type="range"
          aria-label="Throw speed"
          min={25}
          max={300}
          step={5}
          value={value.speed}
          onChange={(event) =>
            onChange({ ...value, speed: Number(event.target.value) })
          }
        />
        <small>Higher values launch the canvas faster.</small>
      </label>
      <label className="momentum-control">
        <span>
          Deceleration <output>{value.deceleration}%</output>
        </span>
        <input
          type="range"
          aria-label="Deceleration"
          min={10}
          max={100}
          step={5}
          value={value.deceleration}
          onChange={(event) =>
            onChange({ ...value, deceleration: Number(event.target.value) })
          }
        />
        <div className="momentum-scale">
          <small>Gentle</small>
          <small>Strong</small>
        </div>
        <small>Higher values bring the canvas to a stop sooner.</small>
      </label>
      <label className="momentum-control">
        <span>
          Maximum speed <output>{(value.maxSpeed / 100).toFixed(2)}×</output>
        </span>
        <input
          type="range"
          aria-label="Maximum speed"
          min={25}
          max={300}
          step={5}
          value={value.maxSpeed}
          onChange={(event) =>
            onChange({ ...value, maxSpeed: Number(event.target.value) })
          }
        />
        <small>Limits the fastest slide after a powerful flick.</small>
      </label>
      <footer>
        <button type="button" onClick={() => onChange({ ...DEFAULT_MOMENTUM })}>
          <Icon name="sliders" size={14} /> Reset defaults
        </button>
        <small>Saved automatically</small>
      </footer>
    </section>
  );
}
