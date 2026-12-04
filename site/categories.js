// Business categories mapped to OpenStreetMap tag filters (Overpass syntax).
// kw = words a user might type in the search bar for this category.
window.CATEGORIES = [
  // Food & drink
  { label: "Restaurants", group: "Food & Drink", q: ['["amenity"="restaurant"]'], kw: ["restaurant", "restaurants", "dining", "eatery"] },
  { label: "Cafes & Coffee Shops", group: "Food & Drink", q: ['["amenity"="cafe"]'], kw: ["cafe", "cafes", "coffee", "coffee shop"] },
  { label: "Fast Food", group: "Food & Drink", q: ['["amenity"="fast_food"]'], kw: ["fast food", "burger", "pizza", "shawarma"] },
  { label: "Bakeries", group: "Food & Drink", q: ['["shop"="bakery"]', '["shop"="pastry"]', '["shop"="confectionery"]'], kw: ["bakery", "bakeries", "cake", "sweets", "pastry"] },
  { label: "Bars & Pubs", group: "Food & Drink", q: ['["amenity"="bar"]', '["amenity"="pub"]'], kw: ["bar", "bars", "pub", "pubs"] },
  { label: "Supermarkets & Grocery", group: "Food & Drink", q: ['["shop"="supermarket"]', '["shop"="convenience"]', '["shop"="greengrocer"]'], kw: ["supermarket", "grocery", "grocer", "mart", "convenience store", "kiryana"] },
  { label: "Butchers", group: "Food & Drink", q: ['["shop"="butcher"]'], kw: ["butcher", "meat shop"] },

  // Health
  { label: "Dentists", group: "Health", q: ['["amenity"="dentist"]', '["healthcare"="dentist"]'], kw: ["dentist", "dentists", "dental", "dental clinic"] },
  { label: "Doctors & Clinics", group: "Health", q: ['["amenity"="doctors"]', '["amenity"="clinic"]', '["healthcare"="doctor"]', '["healthcare"="clinic"]'], kw: ["doctor", "doctors", "clinic", "clinics", "physician", "gp"] },
  { label: "Hospitals", group: "Health", q: ['["amenity"="hospital"]'], kw: ["hospital", "hospitals"] },
  { label: "Pharmacies", group: "Health", q: ['["amenity"="pharmacy"]', '["shop"="chemist"]'], kw: ["pharmacy", "pharmacies", "chemist", "medical store", "drugstore"] },
  { label: "Opticians", group: "Health", q: ['["shop"="optician"]', '["healthcare"="optometrist"]'], kw: ["optician", "optical", "eyewear", "optometrist"] },
  { label: "Physiotherapists", group: "Health", q: ['["healthcare"="physiotherapist"]'], kw: ["physiotherapist", "physio", "physiotherapy"] },
  { label: "Veterinarians", group: "Health", q: ['["amenity"="veterinary"]'], kw: ["vet", "vets", "veterinary", "veterinarian", "animal clinic"] },
  { label: "Laboratories", group: "Health", q: ['["healthcare"="laboratory"]'], kw: ["lab", "laboratory", "diagnostic", "pathology"] },

  // Beauty & fitness
  { label: "Beauty Salons", group: "Beauty & Fitness", q: ['["shop"="beauty"]', '["shop"="cosmetics"]'], kw: ["beauty", "beauty salon", "salon", "parlour", "parlor", "spa"] },
  { label: "Hairdressers & Barbers", group: "Beauty & Fitness", q: ['["shop"="hairdresser"]'], kw: ["hairdresser", "barber", "barbers", "hair salon"] },
  { label: "Gyms & Fitness", group: "Beauty & Fitness", q: ['["leisure"="fitness_centre"]', '["leisure"="sports_centre"]'], kw: ["gym", "gyms", "fitness", "fitness center", "fitness centre"] },
  { label: "Massage & Spa", group: "Beauty & Fitness", q: ['["shop"="massage"]', '["leisure"="spa"]'], kw: ["massage", "spa", "spas"] },

  // Professional services
  { label: "Lawyers", group: "Professional Services", q: ['["office"="lawyer"]'], kw: ["lawyer", "lawyers", "law firm", "attorney", "advocate", "solicitor"] },
  { label: "Accountants", group: "Professional Services", q: ['["office"="accountant"]', '["office"="tax_advisor"]'], kw: ["accountant", "accountants", "accounting", "tax", "tax advisor", "chartered accountant", "ca firm"] },
  { label: "Real Estate Agents", group: "Professional Services", q: ['["office"="estate_agent"]', '["shop"="estate_agent"]'], kw: ["real estate", "realtor", "property", "estate agent", "property dealer"] },
  { label: "Insurance", group: "Professional Services", q: ['["office"="insurance"]'], kw: ["insurance", "insurance agent"] },
  { label: "IT & Software Companies", group: "Professional Services", q: ['["office"="it"]', '["office"="company"]["industry"~"software|^it$|information",i]', '["office"="telecommunication"]'], kw: ["it", "software", "software house", "it company", "tech company", "web development"] },
  { label: "Marketing & Advertising", group: "Professional Services", q: ['["office"="advertising_agency"]', '["office"="marketing"]'], kw: ["marketing", "advertising", "ad agency", "digital marketing", "agency"] },
  { label: "Architects", group: "Professional Services", q: ['["office"="architect"]'], kw: ["architect", "architects", "architecture"] },
  { label: "Consultants", group: "Professional Services", q: ['["office"="consulting"]'], kw: ["consultant", "consultants", "consulting", "consultancy"] },
  { label: "Employment Agencies", group: "Professional Services", q: ['["office"="employment_agency"]'], kw: ["recruitment", "employment agency", "staffing", "hr agency"] },
  { label: "Travel Agencies", group: "Professional Services", q: ['["shop"="travel_agency"]', '["office"="travel_agent"]'], kw: ["travel", "travel agency", "travel agent", "tour operator", "umrah", "hajj"] },
  { label: "Financial Services", group: "Professional Services", q: ['["office"="financial"]', '["office"="financial_advisor"]', '["amenity"="bureau_de_change"]'], kw: ["finance", "financial", "financial advisor", "money exchange", "currency exchange"] },
  { label: "Banks", group: "Professional Services", q: ['["amenity"="bank"]'], kw: ["bank", "banks"] },
  { label: "Printing & Copy Shops", group: "Professional Services", q: ['["shop"="copyshop"]', '["craft"="printer"]'], kw: ["printing", "printer", "print shop", "copy shop", "photocopy", "press"] },

  // Education
  { label: "Schools", group: "Education", q: ['["amenity"="school"]'], kw: ["school", "schools"] },
  { label: "Colleges & Universities", group: "Education", q: ['["amenity"="college"]', '["amenity"="university"]'], kw: ["college", "colleges", "university", "universities"] },
  { label: "Tuition & Language Schools", group: "Education", q: ['["amenity"="language_school"]', '["amenity"="training"]', '["office"="tutoring"]', '["amenity"="prep_school"]'], kw: ["tuition", "academy", "coaching", "language school", "training center", "institute"] },
  { label: "Driving Schools", group: "Education", q: ['["amenity"="driving_school"]'], kw: ["driving school", "driving schools"] },
  { label: "Kindergartens & Daycare", group: "Education", q: ['["amenity"="kindergarten"]', '["amenity"="childcare"]'], kw: ["kindergarten", "nursery", "daycare", "preschool", "montessori"] },

  // Hospitality
  { label: "Hotels", group: "Hospitality", q: ['["tourism"="hotel"]'], kw: ["hotel", "hotels"] },
  { label: "Guest Houses & Hostels", group: "Hospitality", q: ['["tourism"="guest_house"]', '["tourism"="hostel"]', '["tourism"="motel"]'], kw: ["guest house", "guesthouse", "hostel", "motel", "b&b"] },
  { label: "Event Venues & Marquees", group: "Hospitality", q: ['["amenity"="events_venue"]', '["amenity"="conference_centre"]'], kw: ["event venue", "marquee", "banquet", "wedding hall", "conference"] },

  // Retail
  { label: "Clothing Stores", group: "Retail", q: ['["shop"="clothes"]', '["shop"="boutique"]', '["shop"="fashion"]'], kw: ["clothing", "clothes", "boutique", "fashion", "garments"] },
  { label: "Shoe Stores", group: "Retail", q: ['["shop"="shoes"]'], kw: ["shoes", "shoe store", "footwear"] },
  { label: "Jewellery", group: "Retail", q: ['["shop"="jewelry"]'], kw: ["jewelry", "jewellery", "jeweller", "jeweler", "gold"] },
  { label: "Mobile Phone Shops", group: "Retail", q: ['["shop"="mobile_phone"]'], kw: ["mobile", "mobile shop", "phone shop", "cell phone"] },
  { label: "Electronics & Computers", group: "Retail", q: ['["shop"="electronics"]', '["shop"="computer"]', '["shop"="appliance"]'], kw: ["electronics", "computer", "computers", "laptop", "appliance"] },
  { label: "Furniture Stores", group: "Retail", q: ['["shop"="furniture"]', '["shop"="interior_decoration"]'], kw: ["furniture", "interior", "interior design", "decor"] },
  { label: "Hardware & DIY", group: "Retail", q: ['["shop"="hardware"]', '["shop"="doityourself"]', '["shop"="paint"]'], kw: ["hardware", "diy", "paint", "sanitary"] },
  { label: "Bookshops & Stationery", group: "Retail", q: ['["shop"="books"]', '["shop"="stationery"]'], kw: ["books", "bookshop", "bookstore", "stationery"] },
  { label: "Florists", group: "Retail", q: ['["shop"="florist"]'], kw: ["florist", "flowers", "flower shop"] },
  { label: "Gift & Toy Shops", group: "Retail", q: ['["shop"="gift"]', '["shop"="toys"]'], kw: ["gift", "gifts", "toys", "toy shop"] },
  { label: "Pet Shops", group: "Retail", q: ['["shop"="pet"]'], kw: ["pet shop", "pet store", "pets"] },
  { label: "Sports Shops", group: "Retail", q: ['["shop"="sports"]', '["shop"="outdoor"]'], kw: ["sports shop", "sporting goods"] },
  { label: "Perfume & Cosmetics", group: "Retail", q: ['["shop"="perfumery"]', '["shop"="cosmetics"]'], kw: ["perfume", "fragrance", "cosmetics", "attar"] },
  { label: "Tailors & Textiles", group: "Retail", q: ['["shop"="tailor"]', '["craft"="tailor"]', '["shop"="fabric"]'], kw: ["tailor", "tailors", "fabric", "textile", "cloth"] },

  // Automotive
  { label: "Car Dealers", group: "Automotive", q: ['["shop"="car"]'], kw: ["car dealer", "car showroom", "car dealership", "cars"] },
  { label: "Car Repair & Workshops", group: "Automotive", q: ['["shop"="car_repair"]', '["shop"="tyres"]'], kw: ["car repair", "mechanic", "workshop", "garage", "auto repair", "tyres", "tires"] },
  { label: "Car Parts", group: "Automotive", q: ['["shop"="car_parts"]'], kw: ["car parts", "auto parts", "spare parts"] },
  { label: "Car Rental", group: "Automotive", q: ['["amenity"="car_rental"]'], kw: ["car rental", "rent a car", "car hire"] },
  { label: "Car Wash", group: "Automotive", q: ['["amenity"="car_wash"]'], kw: ["car wash"] },
  { label: "Motorcycle Shops", group: "Automotive", q: ['["shop"="motorcycle"]', '["shop"="motorcycle_repair"]'], kw: ["motorcycle", "bike shop", "motorbike"] },

  // Trades & home services
  { label: "Electricians", group: "Trades", q: ['["craft"="electrician"]'], kw: ["electrician", "electricians"] },
  { label: "Plumbers", group: "Trades", q: ['["craft"="plumber"]'], kw: ["plumber", "plumbers", "plumbing"] },
  { label: "Carpenters", group: "Trades", q: ['["craft"="carpenter"]'], kw: ["carpenter", "carpenters", "woodwork"] },
  { label: "Builders & Contractors", group: "Trades", q: ['["craft"="builder"]', '["office"="construction_company"]', '["craft"="roofer"]'], kw: ["builder", "contractor", "construction", "roofer", "construction company"] },
  { label: "HVAC & AC Services", group: "Trades", q: ['["craft"="hvac"]'], kw: ["hvac", "ac repair", "air conditioning"] },
  { label: "Photographers", group: "Trades", q: ['["craft"="photographer"]', '["shop"="photo"]'], kw: ["photographer", "photography", "studio", "photo studio"] },
  { label: "Laundry & Dry Cleaning", group: "Trades", q: ['["shop"="laundry"]', '["shop"="dry_cleaning"]'], kw: ["laundry", "dry cleaning", "dry cleaner"] },
  { label: "Logistics & Courier", group: "Trades", q: ['["office"="logistics"]', '["office"="courier"]', '["office"="moving_company"]'], kw: ["logistics", "courier", "cargo", "movers", "shipping"] },

  // Other
  { label: "Mosques", group: "Community", q: ['["amenity"="place_of_worship"]["religion"="muslim"]'], kw: ["mosque", "mosques", "masjid", "madrasa"] },
  { label: "NGOs & Associations", group: "Community", q: ['["office"="ngo"]', '["office"="association"]', '["office"="charity"]'], kw: ["ngo", "ngos", "charity", "association", "foundation", "trust"] },
  { label: "Factories & Manufacturers", group: "Industry", q: ['["man_made"="works"]', '["industrial"="factory"]', '["office"="company"]["industry"]'], kw: ["factory", "factories", "manufacturer", "manufacturing", "industry", "mill"] },
  { label: "Wholesalers", group: "Industry", q: ['["shop"="wholesale"]', '["wholesale"]'], kw: ["wholesale", "wholesaler", "distributor", "supplier"] },
  { label: "All Companies & Offices", group: "Industry", q: ['["office"="company"]'], kw: ["company", "companies", "office", "offices", "business", "businesses", "firm"] },
];
