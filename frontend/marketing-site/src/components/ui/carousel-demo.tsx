import Card from "./carousel-card";

const CARD_DATA = [
  {
    id: 1,
    imgUrl: '/Gallery/G1.jpg',
    title: 'AI Medical Diagnostics Patent #889',
    content:
      'Utility patent granted for SBIT student research in deep-learning automated radiograph diagnosis. SBIT provides 100% college-funded patent attorney assistance and government filing grants for student inventors.',
  },
  {
    id: 2,
    imgUrl: '/Gallery/G2.jpg',
    title: 'Smart India Hackathon Victory',
    content:
      'SBIT SPARK innovation team winning 1st rank at the national Smart India Hackathon final round, building non-stop working software & hardware prototypes during a 36-hour sprint.',
  },
  {
    id: 3,
    imgUrl: '/Gallery/G3.jpg',
    title: 'CleanTech & Renewable Energy R&D',
    content:
      'Patent pending solar-kinetic hybrid power generation module engineered at SBIT R&D labs with rapid physical prototyping SLA and FDM 3D printing equipment.',
  },
  {
    id: 4,
    imgUrl: '/Gallery/G4.jpg',
    title: 'Annual Student Innovation Exhibition',
    content:
      'Comprehensive annual catalog of faculty and student patents published in Indian & International patent journals with live prototype demonstrations.',
  },
  {
    id: 5,
    imgUrl: '/Gallery/G5.jpg',
    title: 'Autonomous Systems & AI Cluster',
    content:
      'Microcontroller, sensor array, and high-performance NVIDIA GPU clusters for training large-scale computer vision models accessible 24/7 to student researchers.',
  },
  {
    id: 6,
    imgUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=800&q=80',
    title: 'IoT AgTech Sensor Arrays',
    content:
      'Precision soldering, oscilloscope diagnostics, and circuit board etching stations powering IoT soil degradation testing devices.',
  },
];

const DemoOne = () => {
  return (
    <div className="flex w-full min-h-[450px] justify-center items-center py-8">
      <Card data={CARD_DATA}/>
    </div>
  );
};

export { DemoOne };
