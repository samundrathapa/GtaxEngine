import { useEffect } from "react";
import { normalizeVoiceFieldName, ParsedVoiceAction } from "../utils/voiceCommandParser.ts";

export type VoiceActionDetail = ParsedVoiceAction;

export interface UseVoiceActionOptions {
  /** Whether the current form is active and listening for voice actions (default: true) */
  enabled?: boolean;
  /**
   * Callback fired when a voice command inputs or updates a field.
   * @param canonicalField - Normalized canonical field key (e.g., "fullname", "mobile", "ward")
   * @param inputValue - The value to put into the field (e.g., "Rajesh Kumar", "9841234567")
   * @param detail - The full raw event detail
   */
  onAdd?: (canonicalField: string, inputValue: string, detail: VoiceActionDetail) => void;
  /**
   * Callback fired when a voice command requests a save action (e.g. "save taxpayer", "save land").
   * @param detail - The full raw event detail containing target (e.g., "taxpayer", "land")
   */
  onSave?: (detail: VoiceActionDetail) => void;
}

/**
 * Reusable React Hook to add 3-Parameter Voice-to-Action support to ANY form component.
 *
 * @example
 * ```tsx
 * useVoiceAction({
 *   onAdd: (field, value) => {
 *     if (field === "fullname") setForm(p => ({ ...p, name: value }));
 *     if (field === "mobile") setForm(p => ({ ...p, phone: value }));
 *   },
 *   onSave: () => handleDirectSave()
 * });
 * ```
 */
export function useVoiceAction({
  enabled = true,
  onAdd,
  onSave
}: UseVoiceActionOptions) {
  useEffect(() => {
    if (!enabled) return;

    const handleVoiceEvent = (e: Event) => {
      const customEvt = e as CustomEvent<VoiceActionDetail>;
      const detail = customEvt.detail;
      if (!detail) return;

      const { action, input_value, field_name } = detail;

      if (action === "add" || action === "set" || action === "update") {
        if (onAdd) {
          const canonicalField = normalizeVoiceFieldName(field_name);
          onAdd(canonicalField, input_value, detail);
        }
      } else if (action === "save") {
        if (onSave) {
          detail.handled = true;
          onSave(detail);
        }
      }
    };

    window.addEventListener("gtax:voice_action", handleVoiceEvent);
    return () => {
      window.removeEventListener("gtax:voice_action", handleVoiceEvent);
    };
  }, [enabled, onAdd, onSave]);
}

/**
 * Helper to programmatically dispatch a Voice Action event from any component or test.
 */
export function dispatchVoiceAction(
  action: "add" | "set" | "update" | "save",
  inputValue: string,
  fieldName: string
) {
  const detail: VoiceActionDetail = {
    isAction: true,
    action,
    input_value: inputValue,
    field_name: normalizeVoiceFieldName(fieldName)
  };
  window.dispatchEvent(new CustomEvent("gtax:voice_action", { detail }));
}
