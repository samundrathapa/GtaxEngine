# GTAX Voice-to-Action Architecture & Developer Guide

## 1. Executive Summary

The **Voice-to-Action** feature in GTAX allows municipal tax officers and data operators to quickly register taxpayers, enter land parcels, record building structures, and execute saves hands-free via spoken voice commands.

Instead of navigating through generic conversational chatbots, Voice-to-Action uses a **deterministic 3-parameter parsing engine** that intercepts spoken instructions, normalizes the target field name, and directly populates the active form field without interrupting the workflow.

---

## 2. The 3-Parameter Core Concept

Every Voice-to-Action data command is evaluated against three core parameters:

| Parameter | Type | Description | Examples |
|---|---|---|---|
| `action` | String | The operation to execute | `add`, `set`, `update`, `save`, `open` |
| `input_value` | String / Number | The raw data value to insert into the field | `tp-009`, `Rajesh Kumar`, `9841234567`, `412` |
| `field_name` | String | The unique identifier or alias for the input field | `taxpayercode`, `fullname`, `mobile`, `kitta` |

### Concrete Examples:
- **Speech:** `"add tp-009 as taxpayercode"`
  - `action`: `"add"`
  - `input_value`: `"tp-009"`
  - `field_name`: `"taxpayercode"`
  - **Result:** Automatically fills the Taxpayer Code input field with `"tp-009"`.

- **Speech:** `"add rajesh as fullname"`
  - `action`: `"add"`
  - `input_value`: `"rajesh"`
  - `field_name`: `"fullname"`
  - **Result:** Automatically fills the Full Name input field with `"rajesh"`.

- **Speech:** `"save taxpayer"`
  - `action`: `"save"`
  - `field_name`: `"taxpayer"`
  - `input_value`: `""`
  - **Result:** Automatically triggers the Save command for the taxpayer, validates inputs, registers the record in the database, and auto-switches to the Land Entry screen.

---

## 3. Architecture & Execution Pipeline

```
  [ User Speaks into Microphone ]
                 │
                 ▼
    [ Web SpeechRecognition API ]
                 │
                 ▼ (Clean Transcript String)
   [ parseVoiceActionCommand() ]  <─── Evaluated FIRST before AI chat / keywords
                 │
     ┌───────────┴───────────┐
     │ Matched Action?       │ No  ──> Check Nav / Fallback to AI Chatbot
     │ (add / set / save)    │
     └───────────┬───────────┘
                 │ Yes
                 ▼
 1. Keep AI Chatbot closed (`setIsAiChatbotOpen(false)`)
 2. Ensure Form View is active (`setActiveTab("new_taxpayer")`)
 3. Dispatch `window.dispatchEvent("gtax:voice_action", detail)`
 4. Speak TTS Confirmation ("Added Rajesh in Full Name")
 5. Show Top Bar Toast Notification
                 │
                 ▼
  [ Active Form Component (OneDoorRegistrationModal / Any Form) ]
  • Receives `gtax:voice_action` event
  • Updates matching field in React state
  • Highlights field with visual confirmation badge
  • If `action === "save"`: directly performs validation and database commit
```

---

## 4. Supported Spoken Phrases

The parser (`src/utils/voiceCommandParser.ts`) supports flexible human phrasing:

### A. Add / Set Patterns
- `add <input_value> as <field_name>`  
  *(e.g., "add Rajesh Kumar as fullname", "add 9841234567 as mobile")*
- `add <input_value> to <field_name>`  
  *(e.g., "add tp-009 to taxpayercode")*
- `add <input_value> in <field_name>`  
  *(e.g., "add 3 in ward")*
- `set <field_name> to <input_value>`  
  *(e.g., "set fullname to Sita Shrestha", "set kitta to 412")*
- `set <field_name> as <input_value>`  
  *(e.g., "set taxpayercode as TP-2081-0099")*
- `add <input_value> <field_name>` (direct 3-parameter mode)  
  *(e.g., "add Rajesh fullname", "add tp-009 taxpayercode")*

### B. Save & Navigation Patterns
- `"save taxpayer"` / `"save record"`: Saves taxpayer and advances to Land entry.
- `"save land"`: Saves the current land parcel.
- `"save house"`: Saves the building structure.
- `"save floor"`: Saves the floor slab.
- `"open taxpayer"` / `"new taxpayer"`: Switches view to Taxpayer Registration.
- `"close chat"`: Closes any open AI assistant modal.

---

## 5. How to Add Voice-to-Action in Other Forms

Adding voice command capabilities to **any other form** in GTAX requires only three simple steps:

### Step 1: Register Form Fields in `src/config/voiceCommandConfig.json`
Add your new menu and its fields so users can view and edit the voice mappings in the UI:

```json
{
  "menu_name": "Property Rates Master",
  "fields": [
    {
      "field_name": "landrate",
      "label": "Land Rate per Ropani",
      "sample_phrases": ["add 1500000 as landrate", "set landrate to 2000000"]
    },
    {
      "field_name": "wardnumber",
      "label": "Ward Number",
      "sample_phrases": ["add 4 as wardnumber", "set wardnumber to 2"]
    }
  ]
}
```

### Step 2: Use the `useVoiceAction` Hook in Your Component

Import `useVoiceAction` from `../../hooks/useVoiceAction.ts` and attach your state setters:

```tsx
import React, { useState } from "react";
import { useVoiceAction } from "../../hooks/useVoiceAction.ts";

export const LandRateMasterForm: React.FC = () => {
  const [formData, setFormData] = useState({
    ward_no: 1,
    rate_per_unit: 800000,
    remarks: ""
  });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Hook automatically listens to "gtax:voice_action" and normalizes field names
  useVoiceAction({
    onAdd: (canonicalField, inputValue) => {
      if (canonicalField === "ward" || canonicalField === "wardnumber") {
        const wardNum = Number(inputValue.replace(/[^0-9]/g, "")) || 1;
        setFormData(prev => ({ ...prev, ward_no: wardNum }));
        setStatusMsg(`Voice Autofill: Ward set to "${wardNum}"`);
      } else if (canonicalField === "landrate" || canonicalField === "rate") {
        const rateNum = Number(inputValue.replace(/[^0-9]/g, "")) || 0;
        setFormData(prev => ({ ...prev, rate_per_unit: rateNum }));
        setStatusMsg(`Voice Autofill: Rate set to "Rs. ${rateNum.toLocaleString()}"`);
      } else if (canonicalField === "remarks") {
        setFormData(prev => ({ ...prev, remarks: inputValue }));
        setStatusMsg(`Voice Autofill: Remarks set to "${inputValue}"`);
      }
    },
    onSave: (detail) => {
      // Triggered by voice command "save rate" or "save record"
      handleSave();
    }
  });

  const handleSave = async () => {
    // Perform database save...
    setStatusMsg("Land rate record saved successfully!");
  };

  return (
    <form className="space-y-4">
      {statusMsg && (
        <div className="p-3 bg-emerald-50 text-emerald-800 rounded-xl text-xs font-semibold">
          {statusMsg}
        </div>
      )}
      <div>
        <label>Ward Number</label>
        <input
          type="number"
          value={formData.ward_no}
          onChange={e => setFormData({ ...formData, ward_no: Number(e.target.value) })}
        />
      </div>
      <div>
        <label>Rate per Ropani</label>
        <input
          type="number"
          value={formData.rate_per_unit}
          onChange={e => setFormData({ ...formData, rate_per_unit: Number(e.target.value) })}
        />
      </div>
      <button type="button" onClick={handleSave}>Save Rate</button>
    </form>
  );
};
```

### Step 3: Register Canonical Field Aliases (Optional)
If your form introduces brand new domain field names (e.g., `commercialrate`, `roadtype`), add them to `normalizeVoiceFieldName` in `src/utils/voiceCommandParser.ts`:

```typescript
// in src/utils/voiceCommandParser.ts
if (clean.includes("roadtype") || clean.includes("road")) return "roadtype";
if (clean.includes("commercialrate")) return "commercialrate";
```

---

## 6. Real-Time Configuration & Database Persistence

Users and administrators can configure voice commands directly in the application without touching the codebase:

1. Click on your profile in the top-right navigation menu.
2. Select **Voice Command Mappings (वॉयस कमाण्ड)**.
3. Edit the `field_name`, `label`, or `sample_phrases` for any field.
4. Click **Save Configuration to Database & Storage**.
5. The changes are sent to `/api/v1/voice/config`, persisted in `src/config/voiceCommandConfig.json`, and synced across the system.

---

## 7. Troubleshooting & Best Practices

1. **Browser Speech Permission:**
   - Chrome or Edge requires microphone permissions (`chrome://settings/content/microphone`).
2. **Preventing AI Chat Hijacking:**
   - Always ensure `parseVoiceActionCommand()` is evaluated before fallback chat queries in `src/App.tsx`.
3. **Explicit Feedback:**
   - Always render visual feedback (`statusMsg`) or audible speech feedback when a voice action modifies a field so the user knows the input succeeded.
4. **Direct Save Confirmation:**
   - Support a `direct: boolean` flag in your save handlers so voice-triggered saves bypass unnecessary confirmation dialogs and immediately commit the record.

---

## 8. Continuous Hands-Free Auto Voice Mode (No Re-Clicking Required)

In GTAX, operators do **not** need to click the microphone icon repeatedly for every command.

### How Auto-Voice Works Hands-Free:
1. **Always-Listening Loop:** When Auto Voice is turned on, `recognition.continuous = true` is engaged. An auto-restart watcher continuously monitors the speech engine and automatically restarts listening whenever a command finishes or after silence periods.
2. **Multi-Action Flow:**
   - Say `"open taxpayer"` ➔ Registration opens, Auto Voice stays listening.
   - Say `"add tp-009 as taxpayercode"` ➔ Code fills, Auto Voice stays listening.
   - Say `"add rajesh as fullname"` ➔ Name fills, Auto Voice stays listening.
   - Say `"add 9841234567 as mobile"` ➔ Mobile fills, Auto Voice stays listening.
   - Say `"save taxpayer"` ➔ Taxpayer record saves, auto-advances to Land Entry, Auto Voice stays listening.
   - Say `"add 412 as kitta"` ➔ Kitta number fills, Auto Voice stays listening.
   - Say `"save land"` ➔ Land parcel saves, auto-advances to House Entry, Auto Voice stays listening.
3. **Echo Cancellation Guard:** While system TTS is audibly announcing confirmations (e.g. "Added Rajesh in Full Name"), microphone processing is temporarily suspended to prevent the microphone from accidentally capturing its own speaker feedback.
4. **State Persistence:** The user's preference (`gtax_auto_voice`) is remembered in `localStorage` across page reloads.

