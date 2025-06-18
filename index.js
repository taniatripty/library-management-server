
require('dotenv').config(); 

const express = require('express');
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const admin = require('firebase-admin');


let serviceAccount;
try {
  const decoded = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8');
  serviceAccount = JSON.parse(decoded);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
} catch (error) {
  console.error('Failed to initialize Firebase Admin SDK:', error);
  process.exit(1);
}

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors({
  origin: 'https://libary-management-auth.web.app', 
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json());


const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.mos4qzt.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

// Middleware to verify Firebase token
const verifyFireBaseToken = async (req, res, next) => {
  const authHeader = req.headers?.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).send({ message: 'Unauthorized access' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  } catch (error) {
    return res.status(401).send({ message: 'Unauthorized access' });
  }
};


async function run() {
  try {
   // await client.connect();

    const booksCollection = client.db('booksdb').collection('bookscollectiondb');
    const borrowCollection = client.db('borrowdb').collection('borrowcollection');

    app.get('/', (req, res) => {
      res.send('Library Management System API');
    });

    // GET all books
    app.get('/allbooks', async (req, res) => {
      const result = await booksCollection.find().toArray();
      res.send(result);
    });

    // POST new book
    app.post('/allbooks', async (req, res) => {
      const newBook = req.body;
      const result = await booksCollection.insertOne(newBook);
      res.send(result);
    });

    // GET single book
    app.get('/allbooks/:id', async (req, res) => {
      const id = req.params.id;
      const result = await booksCollection.findOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // UPDATE book
    app.put('/allbooks/:id', async (req, res) => {
      const id = req.params.id;
      const updatedBook = req.body;
      const result = await booksCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: updatedBook },
        { upsert: true }
      );
      res.send(result);
    });

    // POST borrow book
    app.post('/borrowbooks', async (req, res) => {
      const { bookId, userName, useremail, returnDate } = req.body;

      try {
        const book = await booksCollection.findOne({ _id: new ObjectId(bookId) });
        if (!book) return res.status(404).send({ success: false, message: "Book not found" });

        if (book.quantity <= 0) {
          return res.status(400).send({ success: false, message: "Book out of stock" });
        }

        const alreadyBorrowed = await borrowCollection.findOne({
          bookId: new ObjectId(bookId),
          useremail
        });

        if (alreadyBorrowed) {
          return res.status(400).send({ success: false, message: "You already borrowed this book" });
        }

        await booksCollection.updateOne(
          { _id: new ObjectId(bookId), quantity: { $gt: 0 } },
          { $inc: { quantity: -1 } }
        );

        const borrow = {
          bookId: new ObjectId(bookId),
          userName,
          useremail,
          photo: book.photo,
          category: book.category,
          bookName: book.name,
          description: book.description,
          quantityAtBorrowTime: book.quantity,
          returnDate,
          borrowDate: new Date().toISOString().split('T')[0],
        };

        const result = await borrowCollection.insertOne(borrow);
        res.send({ success: true, insertedId: result.insertedId });
      } catch (error) {
        console.error("Borrow Error:", error);
        res.status(500).send({ success: false, message: "Internal server error" });
      }
    });

    // GET user's borrowed books (protected)
    app.get('/borrowbooks', verifyFireBaseToken, async (req, res) => {
      const email = req.query.email;
      if (email !== req.decoded.email) {
        return res.status(403).send({ message: 'Forbidden access' });
      }

      const result = await borrowCollection.find({ useremail: email }).toArray();
      res.send(result);
    });

    // DELETE and return a borrowed book
    app.delete('/return-book/:id', async (req, res) => {
      const borrowId = req.params.id;

      try {
        const borrowed = await borrowCollection.findOne({ _id: new ObjectId(borrowId) });
        if (!borrowed) return res.status(404).send({ message: 'Borrowed book not found' });

        const bookId = borrowed.bookId;
        const book = await booksCollection.findOne({ _id: new ObjectId(bookId) });

        if (!book) return res.status(404).send({ message: 'Original book not found' });

        let currentQuantity = book.quantity;
        if (typeof currentQuantity === 'string') {
          const numericQuantity = parseInt(currentQuantity);
          if (isNaN(numericQuantity)) {
            return res.status(400).send({ message: 'Invalid quantity type in DB' });
          }
          await booksCollection.updateOne(
            { _id: new ObjectId(bookId) },
            { $set: { quantity: numericQuantity } }
          );
          currentQuantity = numericQuantity;
        }

        await booksCollection.updateOne(
          { _id: new ObjectId(bookId) },
          { $inc: { quantity: 1 } }
        );

        const result = await borrowCollection.deleteOne({ _id: new ObjectId(borrowId) });

        res.send({
          message: 'Book returned successfully',
          deleted: result.deletedCount,
          updatedQuantity: currentQuantity + 1
        });
      } catch (error) {
        console.error('Return Error:', error);
        res.status(500).send({ message: 'Internal server error', error: error.message });
      }
    });

  } catch (error) {
    console.error('Server Error:', error);
  }
}

run().catch(console.dir);



app.listen(port, () => {
  console.log(`Library server running at http://localhost:${port}`);
});

