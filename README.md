# TeachaKid

An interactive educational platform designed to help students learn and practice various skills through an intuitive interface. The application includes separate interfaces for students and teachers to manage assignments and track progress.

## Features

- **Student Interface** - Interactive learning platform with quiz and worksheet support
- **Teacher Interface** - Manage assignments, monitor student progress, and create exercises
- **Time Telling Worksheets** - Focused practice for telling time with multiple subsections
- **Progress Tracking** - Monitor student performance and learning outcomes
- **Cross-Platform Support** - Works on desktop, tablet, and mobile devices

## Project Structure

```
├── bff-api/              # Backend for Frontend (Express.js server)
│   ├── server.js         # Main server configuration
│   └── package.json      # Node dependencies
├── frontend/             # Frontend assets
│   ├── index.html        # Home page
│   ├── student.html      # Student interface
│   └── teacher.html      # Teacher interface
└── README.md             # This file
```

## Getting Started

### Prerequisites

- Node.js (v14 or higher)
- PostgreSQL database

### Installation

1. Clone the repository
   ```bash
   git clone https://github.com/saikumar-arigonda/teachakid.git
   cd teachakid
   ```

2. Install dependencies
   ```bash
   cd bff-api
   npm install
   ```

3. Configure environment variables
   ```bash
   cp .env.example .env
   # Edit .env with your database credentials
   ```

### Running the Application

Start the BFF server:

```bash
cd bff-api
npm start
```

The application will be available at:
- Home: `http://localhost:3000/`
- Student Interface: `http://localhost:3000/student.html`
- Teacher Interface: `http://localhost:3000/teacher.html`

## API Endpoints

The BFF server provides RESTful API endpoints for student management, assignments, and progress tracking.

## Technology Stack

- **Backend**: Node.js, Express.js
- **Database**: PostgreSQL
- **Frontend**: HTML5, CSS, JavaScript
- **CORS**: Enabled for cross-origin requests

## Features

- No-cache headers for optimal performance on iPad and Safari
- One attempt per question enforcement
- Dynamic date picker for student history tracking
- Responsive design for all devices

## License

ISC

## Author

Saikumar Arigonda
