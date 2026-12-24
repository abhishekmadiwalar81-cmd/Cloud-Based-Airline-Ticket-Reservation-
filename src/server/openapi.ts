export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Meridian Air Reservation API',
    version: '1.0.0',
    description:
      'Versioned REST API for flight search, expiring seat holds, booking lifecycle, sandbox payment processing, e-tickets, staff flight operations, and administrator oversight. Protected endpoints require a Bearer token from Firebase Auth or `/api/v1/auth/login`.',
  },
  servers: [{ url: '/api/v1', description: 'Current environment API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT / Session Token',
        description: 'Firebase ID token or session token returned by `/auth/login` or `/auth/register`.',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: { type: 'string', example: 'Validation failed' },
          code: { type: 'string', example: 'VALIDATION_ERROR' },
          message: { type: 'string' },
          details: { type: 'array', items: { type: 'object' } },
        },
      },
      FlightSummary: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          flightNumber: { type: 'string', example: 'MA104' },
          origin: { type: 'object', properties: { code: { type: 'string', example: 'SFO' }, city: { type: 'string' }, name: { type: 'string' } } },
          destination: { type: 'object', properties: { code: { type: 'string', example: 'HND' }, city: { type: 'string' }, name: { type: 'string' } } },
          departureTime: { type: 'string', format: 'date-time' },
          arrivalTime: { type: 'string', format: 'date-time' },
          durationMinutes: { type: 'integer', example: 660 },
          stops: { type: 'integer', example: 0 },
          status: { type: 'string', enum: ['scheduled', 'boarding', 'delayed', 'cancelled', 'completed'] },
          lowestPriceCents: { type: 'integer', example: 74000 },
          availableSeats: { type: 'integer', example: 54 },
        },
      },
      CreateHoldRequest: {
        type: 'object',
        required: ['seatIds'],
        properties: {
          seatIds: { type: 'array', items: { type: 'integer' }, example: [14, 15] },
        },
      },
      CreateBookingRequest: {
        type: 'object',
        required: ['flightId', 'fareId', 'contactEmail', 'passengers'],
        properties: {
          flightId: { type: 'integer', example: 1 },
          fareId: { type: 'integer', example: 2 },
          holdToken: { type: 'string' },
          idempotencyKey: { type: 'string', example: 'bk-client-uuid-001' },
          contactEmail: { type: 'string', format: 'email' },
          contactPhone: { type: 'string' },
          passengers: {
            type: 'array',
            items: {
              type: 'object',
              required: ['firstName', 'lastName', 'dateOfBirth'],
              properties: {
                firstName: { type: 'string', example: 'Elena' },
                lastName: { type: 'string', example: 'Rodriguez' },
                dateOfBirth: { type: 'string', example: '1991-06-14' },
                passportLast4: { type: 'string', example: '8421' },
                nationality: { type: 'string', example: 'US' },
                seatId: { type: 'integer', nullable: true },
                specialRequest: { type: 'string', nullable: true },
              },
            },
          },
        },
      },
      PaymentRequest: {
        type: 'object',
        required: ['idempotencyKey'],
        properties: {
          idempotencyKey: { type: 'string', example: 'pay-client-uuid-001' },
          cardBrand: { type: 'string', example: 'Visa' },
          cardLast4: { type: 'string', example: '4242' },
          simulateOutcome: { type: 'string', enum: ['succeed', 'fail'], default: 'succeed' },
        },
      },
      CancellationRequest: {
        type: 'object',
        required: ['reason'],
        properties: {
          reason: { type: 'string', example: 'Change of travel plans' },
          changeType: { type: 'string', enum: ['cancellation', 'flight_change'], default: 'cancellation' },
          newFlightId: { type: 'integer', nullable: true },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'API health and integration mode summary',
        responses: { '200': { description: 'Service healthy with adapter modes (mock/sandbox vs live).' } },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new traveler account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password', 'fullName'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 8 },
                  fullName: { type: 'string' },
                  phone: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Traveler registered and session token issued.' },
          '400': { description: 'Validation error', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          '409': { description: 'Email already registered' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Sign in with email and password',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: { email: { type: 'string' }, password: { type: 'string' } },
              },
            },
          },
        },
        responses: { '200': { description: 'Authenticated session token and user profile.' }, '401': { description: 'Invalid credentials.' } },
      },
    },
    '/auth/password-reset/request': {
      post: {
        tags: ['Auth'],
        summary: 'Request a password reset token (sandbox email adapter)',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string' } } } } },
        },
        responses: { '200': { description: 'Generic confirmation returned to prevent account enumeration.' } },
      },
    },
    '/auth/password-reset/confirm': {
      post: {
        tags: ['Auth'],
        summary: 'Confirm password reset using token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token', 'newPassword'],
                properties: { token: { type: 'string' }, newPassword: { type: 'string', minLength: 8 } },
              },
            },
          },
        },
        responses: { '200': { description: 'Password updated.' }, '400': { description: 'Invalid or expired reset token.' } },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get current authenticated user profile and role',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Current user profile.' }, '401': { description: 'Unauthorized.' } },
      },
    },
    '/airports': {
      get: {
        tags: ['Catalog'],
        summary: 'List all airports',
        responses: { '200': { description: 'Array of airport records.' } },
      },
    },
    '/flights': {
      get: {
        tags: ['Flights'],
        summary: 'Search and filter flights with pagination',
        parameters: [
          { name: 'origin', in: 'query', schema: { type: 'string' }, example: 'SFO' },
          { name: 'destination', in: 'query', schema: { type: 'string' }, example: 'HND' },
          { name: 'date', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'maxPrice', in: 'query', schema: { type: 'integer' }, description: 'Max price in USD cents' },
          { name: 'stops', in: 'query', schema: { type: 'integer' }, description: 'Max stops (0 = nonstop)' },
          { name: 'maxDuration', in: 'query', schema: { type: 'integer' }, description: 'Max duration in minutes' },
          { name: 'timeOfDay', in: 'query', schema: { type: 'string', enum: ['morning', 'afternoon', 'evening', 'night'] } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['price_asc', 'price_desc', 'duration_asc', 'departure_asc'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Paginated matching flights.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { $ref: '#/components/schemas/FlightSummary' } },
                    pagination: { type: 'object', properties: { page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' } } },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/flights/{id}': {
      get: {
        tags: ['Flights'],
        summary: 'Get full flight details including fare options and baggage rules',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Flight details and fares.' }, '404': { description: 'Flight not found.' } },
      },
    },
    '/flights/{id}/seats': {
      get: {
        tags: ['Seats'],
        summary: 'Retrieve real-time seat map with occupied, restricted, and active expiring holds',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Seat inventory with hold status and hold expiry.' } },
      },
    },
    '/flights/{id}/holds': {
      post: {
        tags: ['Seats'],
        summary: 'Temporarily hold one or more seats (expires automatically)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateHoldRequest' } } } },
        responses: { '201': { description: 'Seat hold created with holdToken and expiresAt.' }, '409': { description: 'One or more seats are already held or occupied.' } },
      },
      delete: {
        tags: ['Seats'],
        summary: 'Release caller seat holds for a flight',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Held seats released.' } },
      },
    },
    '/bookings': {
      get: {
        tags: ['Bookings'],
        summary: 'List authenticated traveler bookings',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'List of bookings with flight, fare, passenger, and payment details.' } },
      },
      post: {
        tags: ['Bookings'],
        summary: 'Create booking draft/seat-held record with idempotency protection',
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateBookingRequest' } } } },
        responses: { '201': { description: 'Booking created.' }, '409': { description: 'Seat unavailable or expired hold.' } },
      },
    },
    '/bookings/{id}': {
      get: {
        tags: ['Bookings'],
        summary: 'Get a single booking and e-ticket details',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Full booking details.' }, '404': { description: 'Not found.' } },
      },
    },
    '/bookings/{id}/pay': {
      post: {
        tags: ['Payments'],
        summary: 'Idempotent payment and seat confirmation (sandbox mock adapter)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } } },
        responses: {
          '200': { description: 'Payment succeeded and booking confirmed (safe to retry with same idempotencyKey).' },
          '402': { description: 'Payment declined by sandbox provider.' },
          '409': { description: 'Seat hold expired or seat claimed by another traveler.' },
        },
      },
    },
    '/bookings/{id}/cancel': {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel or change a confirmed booking with fare-rule refund check',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CancellationRequest' } } } },
        responses: { '200': { description: 'Cancellation processed with refund/credit record.' } },
      },
    },
    '/staff/flights': {
      get: { tags: ['Staff'], summary: 'List flights with booking impact counts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Staff flight list.' }, '403': { description: 'Requires staff or admin role.' } } },
      post: { tags: ['Staff'], summary: 'Create flight with fares and seat map', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Flight created.' } } },
    },
    '/staff/flights/{id}': {
      patch: { tags: ['Staff'], summary: 'Update schedule, gate, status, or cancel flight (returns affected booking count)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Flight updated.' } } },
    },
    '/staff/seats/{seatId}': {
      patch: { tags: ['Staff'], summary: 'Restrict, release, or reprice a seat', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Seat updated.' } } },
    },
    '/staff/bookings': {
      get: { tags: ['Staff'], summary: 'Review passenger reservations across flights', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Bookings list.' } } },
    },
    '/admin/metrics': {
      get: { tags: ['Admin'], summary: 'Operational KPIs, revenue, cancellations, and load factor', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Operational metrics.' }, '403': { description: 'Requires admin role.' } } },
    },
    '/admin/users': {
      get: { tags: ['Admin'], summary: 'Paginated user directory with search and role filter', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Users list.' } } },
    },
    '/admin/users/{id}/role': {
      patch: { tags: ['Admin'], summary: 'Update user role or active status (audit-logged)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'User role updated.' } } },
    },
    '/admin/audit-events': {
      get: { tags: ['Admin'], summary: 'Paginated audit log of staff and admin actions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Audit event feed.' } } },
    },
  },
} as const;
