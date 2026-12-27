.PHONY: disaster-recover
# The only supported target is the synthetic isolated drill. No deploy target.
disaster-recover:
	python3 -B drill.py --evidence "$(or $(EVIDENCE),EVIDENCE.json)"
