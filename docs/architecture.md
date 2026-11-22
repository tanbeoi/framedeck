# Framedeck architecture

Framedeck is a swipe-based photo proofing app for photographers and clients.
This repository starts with separate frontend, backend, and documentation directories.

## Repository structure

```text
framedeck/
├── frontend/
│   └── .gitkeep
├── backend/
│   └── .gitkeep
├── docs/
│   └── architecture.md
├── README.md
├── .gitignore
└── LICENSE
```

## Responsibilities

- `frontend/`: User interface for photographers and clients, including photo browsing and selection.
- `backend/`: API and server logic for managing galleries, photos, and client selections.
- `docs/`: Architecture notes and project documentation.

The `.gitkeep` files allow Git to track the initially empty application directories.
Technology choices, data storage, authentication, and deployment details are still to be decided.
