## Gesture handling

Clear stale suppression on pointer down. Clearing it on leave risks playing a cry if the original gesture still generates a click. No timeout or additional listener is needed.
