# Fresh Breath — Product Specification & Enhancement Backlog

This document tracks open product requirements, design decisions, and upcoming enhancements for **Fresh Breath** so they remain visible whenever the project is reopened in Google AI Studio.

---

## Next Enhancement (Open — Revisit After User Testing)

### **Requirement Name:** Logical Thread Closure & Post-To-Do Freeze
- **Status:** `OPEN — Pending usability review & live-usage feedback`
- **Priority:** Next planned enhancement
- **Owner Note:** Keep open without implementing yet; revisit after the user has used Fresh Breath for some time and provides feedback on real-world workflow feel.

#### Problem Statement & Intended Behavior
- **Iterative Exploration Phase (Before Closure):**
  While an idea or problem is still being unpacked, a thread must remain open and iterative—allowing consecutive reasoning bubbles, escalations, and refinements one after another until the concept is properly digested.
- **Logical End of a Thread (Closure Trigger):**
  Generating the final To-Dos / planner actions represents the user's explicit agreement that the thread has matured and reached its logical conclusion.
- **Post-Closure State (Freeze / Read-Only):**
  Once the user clicks to finalize and generate the To-Dos, the thread should be marked **Closed**:
  - No further reasoning bubbles, escalations, path reversals, or To-Do regenerations/edits should be allowed on that thread.
  - The thread and its generated To-Dos remain preserved as a read-only record.

#### Open Usability Questions to Revisit With Feedback
1. **Explicit Trigger vs. Automatic Closure:** Should generating **Daily Focus Events** / **Blueprint Tasks** immediately close the thread, or should there be an explicit **"Agree & Finalize To-Dos (Close Thread)"** confirmation step so exploratory drafts don't accidentally lock a thread prematurely?
2. **Completion Checkboxes After Closure:** Once a thread is closed and its To-Dos are frozen against edits, deletions, and regeneration, should the user still be able to check/uncheck To-Dos as *Done* in **Daily Focus**, or should the To-Do items themselves be strictly read-only as well?
3. **Handling Follow-Up Ideas:** If a new thought emerges after a thread is closed, should Fresh Breath offer a one-click **"Start Follow-Up Thread"** link carrying a brief reference from the closed thread while keeping the closed thread immutable?
4. **Visual Distinction in Sidebar & Privacy Lock Separation:** How should **Closed** threads be badged/grouped in the left-hand thread list so they stay clearly distinct from the **6-digit TOTP Privacy Lock**?
